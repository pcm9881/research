import dns from 'node:dns/promises';

/**
 * 네트워크 준비 대기.
 *
 * 왜 필요한가: 2026-08-19 08:57 에 맥이 절전에서 깨어나 catchup 이 발화했지만
 * DNS 가 아직 안 올라와 28개 소스가 전부 getaddrinfo ENOTFOUND 로 76ms 만에
 * 죽었습니다. 잡은 "수집 0건"으로 실패 처리되고 실패 알림까지 나갔습니다.
 *
 * 이건 실패가 아니라 "아직 준비 안 됨"입니다. 디스패처가 5분마다 돌므로
 * 잠깐 기다렸다가, 그래도 안 되면 이번 틱을 건너뛰는 게 맞습니다.
 */
export async function waitForNetwork({ timeoutMs = 90000, log } = {}) {
  const hosts = ['github.com', 'news.ycombinator.com', 'cloudflare.com'];
  const deadline = Date.now() + timeoutMs;
  let waited = false;
  let attempt = 0;

  while (Date.now() < deadline) {
    // 하나만 풀려도 통과. 특정 도메인 장애와 네트워크 단절을 구분합니다.
    const results = await Promise.allSettled(hosts.map((h) => dns.lookup(h)));
    if (results.some((r) => r.status === 'fulfilled')) {
      if (waited) log?.info(`네트워크 복구됨 (${Math.round((Date.now() - (deadline - timeoutMs)) / 1000)}초 대기)`);
      return true;
    }
    if (!waited) {
      log?.warn('네트워크가 아직 준비되지 않았습니다 (절전 해제 직후일 수 있음). 대기합니다…');
      waited = true;
    }
    // DNS 캐시가 실패를 기억하지 않도록 점진적으로 간격을 늘립니다
    await new Promise((r) => setTimeout(r, Math.min(2000 * 2 ** attempt++, 15000)));
  }

  return false;
}
