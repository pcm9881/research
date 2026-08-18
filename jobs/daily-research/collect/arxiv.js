import { fetchWithRetry, stripHtml, truncate } from '../../../core/util.js';

/**
 * arXiv Atom API. 양이 많으므로 기본 비활성입니다.
 * 켤 거라면 interests.boost 키워드로 강하게 필터링하는 걸 권합니다.
 */
export async function collect(cfg) {
  const cats = (cfg.categories ?? ['cs.AI']).map((c) => `cat:${c}`).join('+OR+');
  const url =
    `http://export.arxiv.org/api/query?search_query=${cats}` +
    `&sortBy=submittedDate&sortOrder=descending&max_results=${(cfg.max ?? 10) * 2}`;

  const res = await fetchWithRetry(url);
  const xml = await res.text();

  const entries = xml.split('<entry>').slice(1);
  return entries
    .map((e) => {
      const pick = (tag) => e.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`))?.[1]?.trim();
      const id = pick('id');
      const title = stripHtml(pick('title') ?? '');
      const summary = stripHtml(pick('summary') ?? '');
      const authors = [...e.matchAll(/<name>([\s\S]*?)<\/name>/g)].map((m) => m[1].trim());
      return {
        title,
        url: id,
        author: authors.slice(0, 3).join(', ') + (authors.length > 3 ? ' 외' : ''),
        published_at: pick('published'),
        signals: {},
        raw_summary: truncate(summary, 1200),
      };
    })
    .filter((e) => e.url && e.title)
    .slice(0, cfg.max ?? 10);
}
