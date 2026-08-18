import { fetchWithRetry } from '../../../core/util.js';

/**
 * Algolia HN Search API — 인증 불필요, rate limit 넉넉.
 * front_page 태그는 현재 프론트페이지 스냅샷이라 하루치 커버가 안 됩니다.
 * 지난 24시간 + 점수 필터로 가져오는 쪽이 안정적입니다.
 */
export async function collect(cfg) {
  const since = Math.floor(Date.now() / 1000) - 60 * 60 * 30; // 30시간 (실행 지연 여유)
  const url =
    `https://hn.algolia.com/api/v1/search?tags=story&numericFilters=` +
    `created_at_i>${since},points>${cfg.minPoints ?? 100}&hitsPerPage=${cfg.max ?? 40}`;

  const res = await fetchWithRetry(url);
  const data = await res.json();

  return (data.hits ?? [])
    .filter((h) => h.url || h.story_text)
    .map((h) => ({
      title: h.title,
      // Ask HN 등 자체 글은 HN 링크를 씁니다
      url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
      author: h.author,
      published_at: h.created_at,
      signals: { points: h.points ?? 0, comments: h.num_comments ?? 0 },
      discussion_url: `https://news.ycombinator.com/item?id=${h.objectID}`,
      raw_summary: h.story_text ? h.story_text.slice(0, 500) : '',
    }));
}
