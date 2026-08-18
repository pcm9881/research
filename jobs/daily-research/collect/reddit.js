import Parser from 'rss-parser';
import { stripHtml, truncate } from '../../../core/util.js';

/**
 * Reddit 어댑터.
 *
 * 2026년 현재 `/*.json` 공개 엔드포인트는 인증 없이 접근하면 403 을 반환합니다
 * (브라우저 UA 를 써도 마찬가지). 반면 `/*.rss` 는 여전히 열려 있어 이쪽을 씁니다.
 *
 * 트레이드오프: RSS 에는 score/댓글수가 없습니다. 따라서 minScore 필터가
 * 동작하지 않고, 스코어링 단계에서 기본 가중치를 받게 됩니다.
 * 정확한 지표가 필요하면 Reddit OAuth 앱을 만들어 script-type 토큰으로
 * JSON API 를 호출하도록 바꾸세요 (Phase 2).
 *
 * 요청 간격을 두지 않으면 429 를 맞습니다.
 */
const parser = new Parser({
  timeout: 15000,
  headers: {
    'user-agent':
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
  },
});

export async function collect(cfg) {
  const url = `https://www.reddit.com/r/${cfg.subreddit}/top/.rss?t=${cfg.window ?? 'day'}`;
  const feed = await parser.parseURL(url);

  return (feed.items ?? [])
    .map((item) => {
      const html = item.content ?? item['content:encoded'] ?? '';
      // 링크 포스트면 본문 HTML 안에 외부 URL 이 [link] 앵커로 들어 있습니다.
      const external = html.match(/href="(https?:\/\/(?!www\.reddit\.com)[^"]+)"[^>]*>\s*\[link\]/i)?.[1];
      const permalink = item.link;

      return {
        title: item.title,
        url: external || permalink,
        author: item.author ?? item.creator ?? null,
        published_at: item.isoDate ?? null,
        signals: {}, // RSS 에는 점수가 없습니다
        discussion_url: permalink,
        raw_summary: truncate(stripHtml(html).replace(/\[link\]|\[comments\]/g, '').trim(), 600),
      };
    })
    .filter((i) => i.url && i.title)
    .slice(0, cfg.max ?? 8);
}
