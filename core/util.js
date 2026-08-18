import crypto from 'node:crypto';

/** 추적 파라미터를 제거하고 URL 을 정규화합니다. 중복 판정의 1차 기준. */
const TRACKING_PARAMS = /^(utm_|ref_?$|ref_src|fbclid|gclid|mc_cid|mc_eid|s$|source$)/i;

export function canonicalUrl(raw) {
  try {
    const u = new URL(raw);
    u.hash = '';
    u.protocol = 'https:';
    u.hostname = u.hostname.replace(/^www\./, '').replace(/^m\./, '');
    for (const key of [...u.searchParams.keys()]) {
      if (TRACKING_PARAMS.test(key)) u.searchParams.delete(key);
    }
    // /amp, /amp/ 꼬리 제거
    u.pathname = u.pathname.replace(/\/amp\/?$/, '/').replace(/\/{2,}/g, '/');
    if (u.pathname.length > 1) u.pathname = u.pathname.replace(/\/$/, '');
    return u.toString();
  } catch {
    return raw;
  }
}

export const hashId = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);

/** 제목 유사도용 토큰. 소문자 + 기호 제거 + 불용어 제거. */
const STOP = new Set(['the', 'a', 'an', 'of', 'to', 'in', 'for', 'and', 'or', 'is', 'on', 'with', 'how', 'why', 'what']);
export function titleTokens(title) {
  return new Set(
    String(title)
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((t) => t.length > 2 && !STOP.has(t)),
  );
}

export function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

/** 타임아웃 + 재시도가 붙은 fetch. 소스 하나가 파이프라인 전체를 잡아먹지 않게. */
export async function fetchWithRetry(url, opts = {}) {
  const { timeout = 15000, retries = 2, ...init } = opts;
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    try {
      const res = await fetch(url, {
        ...init,
        signal: ctrl.signal,
        headers: {
          'user-agent': 'daily-research/0.1 (personal digest bot)',
          ...init.headers,
        },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) await sleep(500 * 2 ** attempt);
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Asia/Seoul 기준 YYYY-MM-DD */
export function todayKST(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

export function hoursAgo(iso) {
  if (!iso) return 999;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return 999;
  return (Date.now() - t) / 36e5;
}

export function stripHtml(html = '') {
  return String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export const truncate = (s, n) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s || '');

export function escapeHtml(s = '') {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** 동시 실행 수를 제한한 map. 소스 15개를 한꺼번에 때리지 않기 위함. */
export async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const i = cursor++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}
