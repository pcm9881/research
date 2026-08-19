import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { P, ensureDir } from './paths.js';
import { makeLogger } from './log.js';
import { stateFor, startRun, finishRun, succeededOn } from './state.js';
import { acquireJobLock } from './lock.js';
import { makeClaude } from './claude.js';
import { deliver, failureAlert } from './slack.js';
import { publishJob } from './publish.js';
import { today, timeOnDate } from './schedule.js';
import { fetchWithRetry, sleep, mapLimit } from './util.js';
import { waitForNetwork } from './net.js';

/**
 * 잡 1개 실행. 플랫폼이 책임지는 모든 것이 여기 모여 있습니다:
 * 락 / 타임아웃 / 단계 추적 / 상태기록 / 아카이브 / 발행 / 발송 / 실패알림.
 *
 * 잡은 run(ctx) 하나만 구현하면 됩니다.
 */
export async function runJob(entry, opts = {}) {
  const { meta, mod, name } = entry;
  const date = opts.date ?? today();
  const dryRun = !!opts.dryRun;
  const trigger = opts.trigger ?? 'manual';

  const workDir = ensureDir(P.work(name, date));
  const runDir = ensureDir(P.runs(name, date));
  const log = makeLogger({ file: path.join(runDir, 'run.log'), prefix: name, quiet: opts.quiet });

  // ── 중복 실행 방지 ────────────────────────────────────────────────
  const release = acquireJobLock(name);
  if (!release) {
    log.warn(`${name} 이 이미 실행 중입니다 (락). 이번 실행은 건너뜁니다.`);
    return { status: 'skipped', reason: 'locked' };
  }

  if (opts.skipIfDone && succeededOn(name, date)) {
    log.info(`${date} 는 이미 성공했습니다. 건너뜁니다.`);
    release();
    return { status: 'skipped', reason: 'already-succeeded' };
  }

  const runId = startRun(name, date, trigger);
  const state = stateFor(name);
  const wake = preventSleep(log);
  let stage = 'run';
  const t0 = Date.now();

  const ctx = {
    job: name,
    date,
    dryRun,
    workDir,
    runDir,
    cacheDir: ensureDir(P.cache(name)),
    log,
    state,
    http: fetchWithRetry,
    sleep,
    mapLimit,
    /** 판단이 필요한 부분만 Claude Code 에 위임 */
    claude: makeClaude({ job: name, date, workDir, log, dryRun }),
    /** 진행 단계 표시 — 실패 시 어디였는지 기록됩니다 */
    stage: (s) => {
      stage = s;
      log.stage(s);
    },
  };

  try {
    log.info(`▶ ${name} (${date}, ${trigger}${dryRun ? ', dry-run' : ''})`);

    // ── 네트워크 준비 대기 ──────────────────────────────────────────
    // 절전 해제 직후에는 DNS 가 아직 안 올라와 모든 수집이 즉시 실패합니다.
    // 이건 실패가 아니라 '아직'이므로, 못 기다리면 skipped 로 물러나
    // 다음 틱(5분 뒤)에 다시 시도합니다. 잘못된 실패 알림도 막습니다.
    stage = 'network';
    if (!(await waitForNetwork({ log }))) {
      log.warn('네트워크를 사용할 수 없어 이번 실행을 건너뜁니다. 다음 틱에서 재시도합니다.');
      finishRun(runId, { status: 'skipped', stage: 'network', error: '네트워크 미준비' });
      return { status: 'skipped', reason: 'network-unavailable' };
    }

    // ── 잡 본체 ─────────────────────────────────────────────────────
    const raw = await withTimeout(mod.run(ctx), meta.timeoutMs, `${name} 타임아웃 (${meta.timeoutMs / 1000}s)`);
    if (!raw) throw new Error('run() 이 결과를 반환하지 않았습니다');

    // 플랫폼 메타를 여기서 한 번만 붙입니다.
    // 예전에는 아카이브에 쓸 때만 붙여서, 파일로 읽는 render() 는 date 가 있고
    // 메모리 객체를 받는 slack() 은 date 가 없는 상태가 됐습니다 (실제로 터짐).
    // 아카이브·발행·발송이 모두 같은 객체를 보도록 통일합니다.
    const result = { date, job: name, generatedAt: new Date().toISOString(), ...raw };
    const items = Array.isArray(result.items) ? result.items.length : null;

    // ── 아카이브 (커밋 대상. 렌더링을 다시 돌릴 수 있는 원본) ──────────
    stage = 'archive';
    const archiveDir = ensureDir(P.archive(name));
    fs.writeFileSync(path.join(archiveDir, `${date}.json`), JSON.stringify(result, null, 2));

    // ── 발행 ────────────────────────────────────────────────────────
    if (meta.publish && typeof mod.render === 'function') {
      ctx.stage('발행');
      await publishJob({ entry, log });
    }

    // ── 발송 (deliverAt 까지 대기) ────────────────────────────────────
    if (meta.notify.length) {
      ctx.stage('발송');
      await waitForDeliveryTime({ meta, date, log, dryRun, isManual: trigger === 'manual' });
      const { failed } = await deliver({ job: mod, meta, date, result, state, log, dryRun });
      // 발행은 됐는데 Slack 에 한 건도 못 갔다면 잡의 목적을 달성하지 못한 것입니다.
      // 예전에는 이 경우에도 ✔ 완료 로 찍혀서 미발송을 눈치채지 못했습니다.
      if (failed.length) {
        stage = '발송';
        throw new Error(
          `발송 실패 ${failed.length}건: ` + failed.map((f) => `${f.workspace}${f.channel}(${f.error})`).join(', '),
        );
      }
    }

    finishRun(runId, { status: 'ok', items });
    log.ok(`✔ ${name} 완료 (${Math.round((Date.now() - t0) / 1000)}s${items != null ? `, ${items}건` : ''})`);
    return { status: 'ok', result, items };
  } catch (err) {
    finishRun(runId, { status: 'failed', stage, error: err.stack ?? err.message });
    log.error(`✖ [${stage}] ${err.message}`);
    if (!dryRun) {
      await failureAlert({ job: name, date, stage, error: err.message, log }).catch(() => {});
    }
    return { status: 'failed', stage, error: err };
  } finally {
    wake();
    release();
    // await 필수: 여기서 기다리지 않으면 auto 의 process.exit 이 버퍼에 남은
    // 로그를 잘라먹습니다. 마지막 몇 줄이 실패 원인인 경우가 많으므로 치명적입니다.
    await log.close();
  }
}

/**
 * 잡이 도는 동안 맥이 잠들지 않게 합니다.
 *
 * 왜 필요한가: 2026-08-18 실행에서 맥이 Deep Idle 로 들어가 Claude Code 가
 * 중간에 정지했고, setTimeout 은 절전 중 진행하지 않아 720초 타이머가 88분
 * 뒤에야 발화했습니다. 즉 (1) 잡이 완료되지 못하고 (2) 타임아웃도 무의미해집니다.
 *
 * `caffeinate -i -w <pid>` 는 해당 PID 가 살아 있는 동안만 idle sleep 을 막고,
 * 우리 프로세스가 죽으면 알아서 종료되므로 정리할 것이 없습니다.
 * 뚜껑을 닫은 경우까지 막지는 못합니다 — 그건 catchup 이 복구합니다.
 */
function preventSleep(log) {
  if (process.platform !== 'darwin') return () => {};
  try {
    const child = spawn('caffeinate', ['-i', '-w', String(process.pid)], {
      stdio: 'ignore',
      detached: true,
    });
    child.unref();
    child.on('error', (err) => log.warn(`caffeinate 실행 실패(절전 방지 없음): ${err.message}`));
    return () => {
      try {
        child.kill();
      } catch {
        /* 이미 죽었으면 무시 */
      }
    };
  } catch (err) {
    log.warn(`caffeinate 를 띄우지 못했습니다: ${err.message}`);
    return () => {};
  }
}

function withTimeout(promise, ms, message) {
  let timer;
  return Promise.race([
    Promise.resolve(promise).finally(() => clearTimeout(timer)),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms);
    }),
  ]);
}

/**
 * 결과가 08:40 에 준비돼도 09:00 에 보냅니다.
 * 수동 실행이나 과거 날짜 재실행에서는 기다리지 않습니다.
 */
async function waitForDeliveryTime({ meta, date, log, dryRun, isManual }) {
  if (!meta.deliverAt || dryRun || isManual || date !== today()) return;
  const target = +timeOnDate(date, meta.deliverAt, meta.timezone);
  const waitMs = target - Date.now();
  if (waitMs <= 0) return;
  if (waitMs > 2 * 60 * 60 * 1000) {
    log.warn(`발송 예정(${meta.deliverAt})까지 2시간 넘게 남아 대기하지 않고 즉시 보냅니다.`);
    return;
  }
  log.info(`${meta.deliverAt} 발송까지 ${Math.round(waitMs / 1000)}초 대기…`);
  await sleep(waitMs);
}
