import { spawn } from 'node:child_process';
import path from 'node:path';
import { P } from './paths.js';
import { loadJobs } from './registry.js';
import { lastRun, succeededOn, reapStaleRuns } from './state.js';
import { matches, lastFireBetween, today, tzParts } from './schedule.js';
import { checkHealth } from './health.js';
import { alert } from './slack.js';

/**
 * launchd 가 5분마다 호출하는 유일한 진입점.
 *
 * 잡마다 plist 를 만들지 않는 이유: PATH·TCC 설정과 놓친 실행 복구 로직을
 * 한 곳에만 두기 위함입니다. 잡 추가는 jobs/ 에 디렉토리 하나 추가로 끝납니다.
 *
 * 각 잡은 별도 프로세스로 띄웁니다. 잡 하나가 죽거나 멈춰도 디스패처와
 * 다른 잡은 영향받지 않습니다.
 */
export async function tick({ log, now = new Date(), force = false, dryRun = false } = {}) {
  const reaped = reapStaleRuns();
  if (reaped) log.warn(`응답 없이 남아 있던 실행 ${reaped}건을 실패로 정리했습니다.`);

  const { jobs, errors } = await loadJobs();
  for (const e of errors) {
    log.error(`잡 로드 실패 — ${e.name}: ${e.error}`);
    await alert({
      title: `⚠️ 잡 로드 실패: ${e.name}`,
      lines: [`오류: \`${e.error}\``, '`auto status` 로 확인하세요.'],
      key: `loadfail:${e.name}`,
      log,
    }).catch(() => {});
  }

  const due = [];
  for (const entry of jobs) {
    const decision = shouldRun(entry, now, { force });
    if (decision.run) due.push({ entry, ...decision });
    else log.info(`  ${entry.name.padEnd(20)} 대기 — ${decision.reason}`);
  }

  if (!due.length) {
    log.info('실행할 잡이 없습니다.');
  } else {
    log.info(`실행 대상 ${due.length}건: ${due.map((d) => `${d.entry.name}(${d.trigger})`).join(', ')}`);
    // 병렬로 띄우되 각자 독립 프로세스. claude 호출은 core/claude.js 가 직렬화합니다.
    await Promise.all(due.map((d) => spawnJob(d, { log, dryRun })));
  }

  // 정체 감지는 디스패처 틱마다 (하루 한 번만 알림 — shouldAlert 쿨다운)
  await checkHealth({ jobs, log, now }).catch((err) => log.error(`health 체크 실패: ${err.message}`));

  return { due: due.length, jobs: jobs.length, errors: errors.length };
}

/**
 * 이 잡을 지금 돌려야 하는가?
 *
 *  1) 이번 분이 cron 에 정확히 매칭 → scheduled
 *  2) 마지막 성공 이후 발화 시점이 지나갔고 유예시간 안 → catchup
 *     (맥이 자고 있어 08:30 을 놓쳤다가 10시에 깨어난 경우)
 */
export function shouldRun(entry, now, { force = false } = {}) {
  const { meta, name } = entry;

  if (!meta.enabled) return { run: false, reason: '비활성(meta.enabled=false)' };
  if (force) return { run: true, trigger: 'manual', date: today(now) };

  const date = today(now);

  if (matches(meta.cron, now, meta.timezone)) {
    if (succeededOn(name, date)) return { run: false, reason: `${date} 이미 성공` };
    return { run: true, trigger: 'scheduled', date };
  }

  if (!meta.catchup) {
    return { run: false, reason: `예정 아님 (${meta.schedule})` };
  }

  const last = lastRun(name, { okOnly: true });
  // 한 번도 성공한 적 없으면 유예시간만큼만 거슬러 봅니다 (첫 설치 직후 폭주 방지)
  const since = last ? new Date(last.started_at) : new Date(+now - meta.catchupGraceMs);
  const missed = lastFireBetween(meta.cron, since, now, meta.timezone);

  if (!missed) return { run: false, reason: `예정 아님 (${meta.schedule})` };

  const lateMs = +now - +missed;
  if (lateMs > meta.catchupGraceMs) {
    return { run: false, reason: `놓친 실행이 너무 오래됨 (${Math.round(lateMs / 3600000)}h)` };
  }

  const missedDate = today(missed, meta.timezone);
  if (succeededOn(name, missedDate)) return { run: false, reason: `${missedDate} 이미 성공` };

  return {
    run: true,
    trigger: 'catchup',
    date: missedDate,
    reason: `${Math.round(lateMs / 60000)}분 늦은 복구 실행`,
  };
}

/** 잡을 별도 프로세스로 실행 */
function spawnJob({ entry, trigger, date }, { log, dryRun }) {
  return new Promise((resolve) => {
    const args = [path.join(P.root, 'auto'), 'run', entry.name, '--date', date, '--trigger', trigger, '--quiet'];
    if (dryRun) args.push('--dry-run');

    const child = spawn(process.execPath, args, {
      cwd: P.root,
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: false,
    });

    const err = [];
    child.stderr.on('data', (d) => err.push(d));
    child.on('error', (e) => {
      log.error(`${entry.name} 프로세스 실행 실패: ${e.message}`);
      resolve();
    });
    child.on('close', (code) => {
      if (code === 0) log.ok(`${entry.name} 완료`);
      else log.error(`${entry.name} 종료 코드 ${code}${err.length ? ` — ${Buffer.concat(err).toString().slice(0, 300)}` : ''}`);
      resolve();
    });
  });
}

export { tzParts };
