import Parser from 'rss-parser';
import { hoursAgo, stripHtml, truncate } from '../../../core/util.js';

// 여러 사이트(naver-d2 등)가 봇처럼 보이는 UA 에 406/403 을 돌려줍니다.
// Reddit 에서도 같은 문제를 겪어 브라우저 UA 로 통일했습니다.
const parser = new Parser({
  timeout: 15000,
  headers: {
    'user-agent':
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
    accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*',
  },
});

/** 범용 RSS/Atom 어댑터. 소스 대부분이 이걸 씁니다. */
export async function collect(cfg) {
  const feed = await parser.parseURL(cfg.url);
  // 기본 72시간. 발행 빈도가 낮은 블로그는 소스별로 더 길게 잡습니다.
  // 이미 다룬 글은 seen DB 가 억제하고, 오래된 글은 스코어의 freshness 항이
  // 알아서 밀어냅니다. 창을 좁게 잡으면 주 1회 블로그가 영영 못 들어옵니다.
  const maxAge = cfg.maxAgeHours ?? 72;

  return (feed.items ?? [])
    .map((item) => {
      const published = item.isoDate || item.pubDate || null;
      const body = item.contentSnippet || stripHtml(item['content:encoded'] || item.content || '');
      return {
        title: (item.title ?? '').trim(),
        url: item.link,
        author: item.creator || item.author || feed.title,
        published_at: published ? new Date(published).toISOString() : null,
        signals: {},
        raw_summary: truncate(body, 600),
      };
    })
    .filter((i) => i.url && i.title)
    // 발행 시각이 없는 피드도 있으므로 null 은 통과시킵니다 (dedupe 가 걸러줌)
    .filter((i) => !i.published_at || hoursAgo(i.published_at) <= maxAge)
    .slice(0, cfg.max ?? 10);
}
