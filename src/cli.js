#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { loadDotenv } from './lib/env.js';
import { todayKST, sleep } from './lib/util.js';
import { log, initLog, closeLog } from './lib/log.js';
import { recordSeen, markPublished, recordRun, lastSuccessfulRun } from './lib/db.js';
import { runCollect } from './pipeline/collect.js';
import { runScore } from './pipeline/score.js';
import { runEnrich } from './pipeline/enrich.js';
import { runCurate, validateDigest } from './pipeline/curate.js';
import { runRender } from './pipeline/render.js';
import { runNotify, notifyFailure } from './pipeline/notify.js';
import { slack } from '../config/slack.js';
import { interests } from '../config/interests.js';

loadDotenv();

const { values: flags, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    date: { type: 'string' },
    'dry-run': { type: 'boolean', default: false },
    'no-wait': { type: 'boolean', default: false },
    catchup: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

const command = positionals[0] ?? 'run';
const date = flags.date ?? todayKST();
const workDir = path.resolve('work', date);
const runDir = path.resolve('runs', date);

if (flags.help) {
  printHelp();
  process.exit(0);
}

fs.mkdirSync(workDir, { recursive: true });
initLog(runDir);

try {
  await main();
} catch (err) {
  log.error(err.stack ?? String(err));
  process.exitCode = 1;
}

// 로그를 flush 한 뒤 명시적으로 종료합니다. keep-alive 소켓이 이벤트 루프에
// 남아 있어 자연 종료를 기다리면 launchd 가 프로세스를 붙잡고 있게 됩니다.
await closeLog();
process.exit(process.exitCode ?? 0);

async function main() {
  switch (command) {
    case 'run':
      return await full();
    case 'collect':
      return await collectOnly();
    case 'curate':
      return await curateOnly();
    case 'render':
      return runRender(loadDigest());
    case 'notify':
      return await runNotify({ date, digest: loadDigest(), dryRun: flags['dry-run'] });
    case 'status':
      return status();
    default:
      printHelp();
      process.exitCode = 1;
  }
}

/** 전체 파이프라인. 각 단계 산출물이 디스크에 남으므로 중간부터 재실행 가능합니다. */
async function full() {
  // launchd 가 놓친 실행 복구용: 오늘 것이 이미 성공했으면 아무것도 안 합니다
  if (flags.catchup && lastSuccessfulRun() === date) {
    log.info(`${date} 는 이미 성공적으로 실행됨. 종료.`);
    return;
  }
  if (interests.skipWeekends && [0, 6].includes(new Date(`${date}T00:00:00+09:00`).getDay())) {
    log.info('주말 스킵 설정이 켜져 있습니다. 종료.');
    return;
  }

  let stage = 'collect';
  try {
    log.stage('1. 수집');
    const { items, failures } = await runCollect();
    if (!items.length) throw new Error('수집된 항목이 0건입니다. 네트워크를 확인하세요.');
    recordSeen(items);
    write('raw.json', { date, items, failures });

    stage = 'score';
    log.stage('2. 중복 제거 & 스코어링');
    const candidates = runScore(items);
    if (!candidates.length) throw new Error('후보가 0건입니다. interests.mute 가 너무 공격적일 수 있습니다.');

    stage = 'enrich';
    log.stage('3. 본문 추출');
    await runEnrich(candidates);

    stage = 'curate';
    log.stage('4. 큐레이션 & 번역 (Claude Code)');
    const digest = await runCurate({ date, workDir, candidates });
    digest.failures = failures;
    write('digest.validated.json', digest);

    stage = 'render';
    log.stage('5. HTML 생성');
    runRender(digest);
    markPublished(digest.items.map((i) => i.id));

    stage = 'notify';
    log.stage('6. Slack 발송');
    await waitUntilDeliveryTime();
    const sent = await runNotify({ date, digest, dryRun: flags['dry-run'] });

    recordRun(date, 'ok', digest.items.length);
    log.stage('완료');
    log.ok(
      `${date} — ${digest.items.length}건 발행 / ${sent.length}개 채널 발송` +
        (failures.length ? ` / 소스 ${failures.length}개 실패` : ''),
    );
  } catch (err) {
    recordRun(date, `failed:${stage}`, null);
    log.error(`[${stage}] ${err.message}`);
    await notifyFailure({ date, stage, error: err.stack ?? err.message });
    throw err;
  }
}

async function collectOnly() {
  const { items, failures } = await runCollect();
  recordSeen(items);
  const candidates = runScore(items);
  await runEnrich(candidates);
  write('raw.json', { date, items, failures });
  log.ok(`후보 ${candidates.length}건 → ${workDir}/candidates.json 은 curate 단계에서 생성됩니다`);
  write('candidates.enriched.json', { date, candidates });
}

async function curateOnly() {
  const file = path.join(workDir, 'candidates.enriched.json');
  if (!fs.existsSync(file)) throw new Error(`먼저 collect 를 실행하세요: npm run collect -- --date ${date}`);
  const { candidates } = JSON.parse(fs.readFileSync(file, 'utf8'));
  const digest = await runCurate({ date, workDir, candidates });
  write('digest.validated.json', digest);
}

function loadDigest() {
  for (const f of ['digest.validated.json', 'digest.json']) {
    const p = path.join(workDir, f);
    if (fs.existsSync(p)) {
      const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (f === 'digest.json') {
        // Claude 원본이면 검증을 한 번 거칩니다
        const enriched = path.join(workDir, 'candidates.enriched.json');
        if (fs.existsSync(enriched)) {
          const { candidates } = JSON.parse(fs.readFileSync(enriched, 'utf8'));
          return validateDigest(raw, candidates).valid;
        }
      }
      return raw;
    }
  }
  // 이미 발행된 과거 다이제스트에서 로드
  const archived = path.resolve('data/digests', `${date}.json`);
  if (fs.existsSync(archived)) return JSON.parse(fs.readFileSync(archived, 'utf8'));
  throw new Error(`${date} 의 digest 를 찾을 수 없습니다.`);
}

/** 09:00 정각 발송. 이미 지났거나 --no-wait 이면 즉시. */
async function waitUntilDeliveryTime() {
  if (flags['no-wait'] || flags['dry-run'] || flags.date) return;
  const [h, m] = slack.deliverAt.split(':').map(Number);
  const target = new Date(`${date}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+09:00`).getTime();
  const waitMs = target - Date.now();
  if (waitMs <= 0) return;
  if (waitMs > 60 * 60 * 1000) return; // 한 시간 넘게 남았으면 뭔가 잘못된 것
  log.info(`${slack.deliverAt} 발송까지 ${Math.round(waitMs / 1000)}초 대기…`);
  await sleep(waitMs);
}

function status() {
  const last = lastSuccessfulRun();
  log.info(`마지막 성공 실행: ${last ?? '없음'}`);
  log.info(`오늘(KST): ${todayKST()}`);
  const archived = fs.existsSync('data/digests') ? fs.readdirSync('data/digests').length : 0;
  log.info(`보관된 다이제스트: ${archived}일치`);
}

function write(name, data) {
  fs.writeFileSync(path.join(workDir, name), JSON.stringify(data, null, 2));
}

function printHelp() {
  console.log(`
데일리 리서치 파이프라인

  node src/cli.js <command> [options]

명령
  run        전체 파이프라인 (기본값)
  collect    수집 + 스코어링 + 본문추출까지만
  curate     Claude Code 큐레이션만 (collect 이후)
  render     digest → HTML 만 다시 생성
  notify     Slack 발송만
  status     마지막 실행 상태

옵션
  --date YYYY-MM-DD   대상 날짜 (기본: 오늘 KST)
  --dry-run           Slack 전송 안 함. 개발 중엔 항상 이걸 쓰세요
  --no-wait           09:00 대기 없이 즉시 발송
  --catchup           오늘 이미 성공했으면 아무것도 안 함 (launchd 복구용)

예시
  npm run dry                          # 전체 실행하되 Slack 은 안 보냄
  npm run render -- --date 2026-08-18  # 그날 HTML 만 다시 생성
`);
}
