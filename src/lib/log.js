import fs from 'node:fs';
import path from 'node:path';

let logStream = null;

export function initLog(runDir) {
  fs.mkdirSync(runDir, { recursive: true });
  logStream = fs.createWriteStream(path.join(runDir, 'run.log'), { flags: 'a' });
}

function write(level, msg) {
  const line = `${new Date().toISOString()} ${level.padEnd(5)} ${msg}`;
  const color = { INFO: '\x1b[36m', OK: '\x1b[32m', WARN: '\x1b[33m', ERROR: '\x1b[31m' }[level] || '';
  console.log(`${color}${level.padEnd(5)}\x1b[0m ${msg}`);
  logStream?.write(line + '\n');
}

/**
 * 로그 스트림을 닫고 flush 를 기다립니다.
 * 배치 CLI 는 명시적으로 종료해야 합니다 — rss-parser/fetch 가 남긴
 * keep-alive 소켓이 이벤트 루프를 붙들고 있어 그냥 두면 프로세스가
 * 끝나지 않습니다. launchd 가 이 프로세스를 기다리므로 치명적입니다.
 */
export function closeLog() {
  return new Promise((resolve) => {
    if (!logStream) return resolve();
    logStream.end(resolve);
    logStream = null;
  });
}

export const log = {
  info: (m) => write('INFO', m),
  ok: (m) => write('OK', m),
  warn: (m) => write('WARN', m),
  error: (m) => write('ERROR', m),
  /** 단계 구분선 — 로그에서 어느 단계에서 죽었는지 즉시 보이게 */
  stage: (m) => write('INFO', `\n━━━ ${m} ${'━'.repeat(Math.max(0, 50 - m.length))}`),
};
