import fs from 'node:fs';
import path from 'node:path';
import { P, ensureDir } from './paths.js';

/**
 * 프로세스 간 락. 디스패처가 잡을 서브프로세스로 띄우므로 메모리 뮤텍스로는
 * 부족합니다. O_EXCL 파일 생성 + PID 생존 확인으로 처리합니다.
 */

const alive = (pid) => {
  try {
    process.kill(pid, 0); // 시그널 0 = 존재 확인만
    return true;
  } catch (err) {
    return err.code === 'EPERM'; // 다른 사용자 소유지만 살아있음
  }
};

/** 죽은 프로세스가 남긴 락이면 제거하고 true */
function clearIfStale(file) {
  try {
    const { pid, at } = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (pid && alive(pid)) return false;
    fs.rmSync(file, { force: true });
    return true;
  } catch {
    // 읽을 수 없는 락 파일은 파손된 것으로 보고 제거
    fs.rmSync(file, { force: true });
    return true;
  }
}

/** 즉시 획득 시도. 실패하면 null. */
export function tryAcquire(file) {
  ensureDir(path.dirname(file));
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = fs.openSync(file, 'wx');
      fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }));
      fs.closeSync(fd);
      return () => fs.rmSync(file, { force: true });
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      if (!clearIfStale(file)) return null;
    }
  }
  return null;
}

/** 잡 단위 락 — 같은 잡이 동시에 두 번 돌지 않게 */
export const acquireJobLock = (job) => tryAcquire(P.lock(job));

/**
 * N슬롯 세마포어. 슬롯이 빌 때까지 대기합니다.
 *
 * Claude Code 호출에 이걸 씌우는 이유: 잡 5개가 전부 9시에 예약돼 있으면
 * claude -p 가 동시에 5개 떠서 rate limit 에 걸립니다. 잡이 늘어난 뒤에
 * 터지면 원인 찾기 어려운 종류의 문제라 처음부터 직렬화합니다.
 */
export async function withSlot(name, maxSlots, fn, { timeoutMs = 30 * 60 * 1000, log } = {}) {
  const deadline = Date.now() + timeoutMs;
  let release = null;
  let waited = false;

  while (!release) {
    for (let i = 1; i <= maxSlots; i++) {
      release = tryAcquire(path.join(P.var, 'locks', `${name}-${i}.lock`));
      if (release) break;
    }
    if (release) break;
    if (Date.now() > deadline) throw new Error(`${name} 슬롯 대기 시간 초과 (${timeoutMs / 1000}s)`);
    if (!waited) {
      log?.info(`${name} 슬롯 대기 중 (동시 실행 상한 ${maxSlots})…`);
      waited = true;
    }
    await new Promise((r) => setTimeout(r, 3000));
  }

  try {
    return await fn();
  } finally {
    release();
  }
}
