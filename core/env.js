import fs from 'node:fs';
import path from 'node:path';

/** 의존성 없는 최소 .env 로더. 이미 설정된 환경변수는 덮어쓰지 않습니다. */
export function loadDotenv(file = '.env') {
  const p = path.resolve(file);
  if (!fs.existsSync(p)) return false;
  for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/i);
    if (!m) continue;
    const val = m[2].trim().replace(/^["']|["']$/g, '');
    if (val && process.env[m[1]] === undefined) process.env[m[1]] = val;
  }
  return true;
}
