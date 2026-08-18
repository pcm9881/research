import fs from 'node:fs';
import path from 'node:path';
import { renderDay, renderIndex, renderArchive, renderSearch, renderFeed } from '../render/template.js';
import { log } from '../lib/log.js';

const DOCS = path.resolve('docs');
const DATA = path.resolve('data/digests');

/**
 * digest.json → 정적 HTML.
 *
 * LLM 에게 HTML 을 직접 쓰게 하지 않는 이유가 여기 있습니다:
 * 템플릿을 고치면 과거 300일치가 전부 같이 갱신됩니다.
 */
export function runRender(digest) {
  fs.mkdirSync(DATA, { recursive: true });

  // 원본 digest 는 별도 보관 — 렌더링을 다시 돌릴 수 있어야 합니다
  if (digest) {
    fs.writeFileSync(path.join(DATA, `${digest.date}.json`), JSON.stringify(digest, null, 2));
  }

  const all = loadAllDigests();
  if (!all.length) throw new Error('렌더링할 digest 가 없습니다.');

  // ── 일별 페이지 ──────────────────────────────────────────
  for (const d of all) {
    const [y, m, day] = d.date.split('-');
    const dir = path.join(DOCS, y, m);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${day}.html`), renderDay(d, { relRoot: '../..' }));
  }

  const summaries = all.map((d) => ({
    date: d.date,
    headline: d.headline,
    count: d.items.length,
    titles: d.items.slice(0, 5).map((i) => i.title_ko),
  }));

  // ── 인덱스 / 아카이브 / 검색 / RSS ────────────────────────
  fs.writeFileSync(path.join(DOCS, 'index.html'), renderIndex(all[0], summaries.slice(0, 20)));
  fs.writeFileSync(path.join(DOCS, 'archive.html'), renderArchive(summaries));
  fs.writeFileSync(path.join(DOCS, 'search.html'), renderSearch());
  fs.writeFileSync(
    path.join(DOCS, 'feed.xml'),
    renderFeed(summaries, process.env.SITE_BASE_URL || 'https://example.github.io/research'),
  );

  // ── 검색 인덱스 ──────────────────────────────────────────
  // 6개월 뒤 "그 GPU 관련 글 뭐였지" 를 위한 것. 이게 이 프로젝트의 진짜 가치입니다.
  const index = [];
  for (const d of all) {
    for (const it of d.items) {
      index.push({
        d: d.date,
        t: it.title_ko,
        u: it.url,
        s: it.tldr,
        h: [it.title_ko, it.title_original, it.tldr, it.why_it_matters, ...(it.points ?? []), ...(it.topics ?? [])]
          .filter(Boolean)
          .join(' ')
          .toLowerCase(),
      });
    }
  }
  fs.writeFileSync(path.join(DOCS, 'search-index.json'), JSON.stringify(index));

  // GitHub Pages 가 Jekyll 로 처리하지 않도록
  fs.writeFileSync(path.join(DOCS, '.nojekyll'), '');

  log.ok(`HTML 생성: ${all.length}일치 / 색인 ${index.length}건 → docs/`);
  return { days: all.length, indexed: index.length };
}

export function loadAllDigests() {
  if (!fs.existsSync(DATA)) return [];
  return fs
    .readdirSync(DATA)
    .filter((f) => f.endsWith('.json'))
    .sort((a, b) => b.localeCompare(a))
    .map((f) => JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')))
    .filter((d) => d?.date && Array.isArray(d.items) && d.items.length);
}
