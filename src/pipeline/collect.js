import { enabledSources } from '../../config/sources.js';
import { canonicalUrl, hashId, mapLimit } from '../lib/util.js';
import { log } from '../lib/log.js';

import * as hackernews from '../collect/hackernews.js';
import * as rss from '../collect/rss.js';
import * as reddit from '../collect/reddit.js';
import * as githubTrending from '../collect/github-trending.js';
import * as arxiv from '../collect/arxiv.js';

const ADAPTERS = {
  hackernews,
  rss,
  reddit,
  arxiv,
  'github-trending': githubTrending,
};

/**
 * 모든 소스에서 수집해 공통 스키마로 정규화합니다.
 *
 * 소스는 **독립 실패**합니다. arXiv 가 죽어도 나머지 12개로 다이제스트가 나갑니다.
 * 실패 목록은 반환값에 담아 리포트 하단과 실패 알림에 씁니다.
 */
export async function runCollect() {
  const sources = enabledSources();
  const failures = [];

  const results = await mapLimit(sources, 5, async (src) => {
    const adapter = ADAPTERS[src.type];
    if (!adapter) {
      failures.push({ source: src.id, error: `알 수 없는 어댑터: ${src.type}` });
      return [];
    }
    const t0 = Date.now();
    try {
      const raw = await adapter.collect(src);
      const items = raw.map((r) => normalize(r, src));
      log.ok(`  ${src.label.padEnd(24)} ${String(items.length).padStart(3)}건  (${Date.now() - t0}ms)`);
      return items;
    } catch (err) {
      failures.push({ source: src.id, error: err.message });
      log.warn(`  ${src.label.padEnd(24)} 실패 — ${err.message}`);
      return [];
    }
  });

  const items = results.flat();
  log.info(`총 ${items.length}건 수집 / 소스 ${sources.length}개 중 ${failures.length}개 실패`);
  return { items, failures };
}

function normalize(raw, src) {
  const url = canonicalUrl(raw.url);
  return {
    id: hashId(url),
    source: src.id,
    source_label: src.label,
    source_weight: src.weight ?? 1,
    lang: src.lang ?? 'en',
    topics: [...(src.topics ?? [])],
    title: raw.title?.trim() ?? '',
    url,
    original_url: raw.url,
    author: raw.author ?? null,
    published_at: raw.published_at ?? null,
    signals: raw.signals ?? {},
    discussion_url: raw.discussion_url ?? null,
    raw_summary: raw.raw_summary ?? '',
    extra: raw.extra ?? {},
  };
}
