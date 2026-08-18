import fs from 'node:fs';
import path from 'node:path';

const COLOR = { INFO: '\x1b[36m', OK: '\x1b[32m', WARN: '\x1b[33m', ERROR: '\x1b[31m' };

/**
 * 잡별 로거. 콘솔 + 파일에 동시에 씁니다.
 *
 * close() 를 반드시 불러야 합니다 — 파일 스트림이 열려 있으면 이벤트 루프가
 * 살아 있어 프로세스가 종료되지 않고, launchd 가 무한정 기다립니다.
 */
export function makeLogger({ file, prefix = '', quiet = false } = {}) {
  let stream = null;
  if (file) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    stream = fs.createWriteStream(file, { flags: 'a' });
  }

  const write = (level, msg) => {
    const line = `${new Date().toISOString()} ${level.padEnd(5)} ${prefix ? `[${prefix}] ` : ''}${msg}`;
    stream?.write(line + '\n');
    if (!quiet) console.log(`${COLOR[level] ?? ''}${level.padEnd(5)}\x1b[0m ${msg}`);
  };

  return {
    info: (m) => write('INFO', m),
    ok: (m) => write('OK', m),
    warn: (m) => write('WARN', m),
    error: (m) => write('ERROR', m),
    stage: (m) => write('INFO', `── ${m} ${'─'.repeat(Math.max(0, 44 - m.length))}`),
    close: () =>
      new Promise((resolve) => {
        if (!stream) return resolve();
        stream.end(resolve);
        stream = null;
      }),
  };
}

/** 파일 없이 콘솔만 */
export const consoleLogger = (opts = {}) => makeLogger(opts);
