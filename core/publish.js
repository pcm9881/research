import fs from 'node:fs';
import path from 'node:path';
import { P, ensureDir } from './paths.js';
import { escapeHtml } from './util.js';

/**
 * 정적 사이트 발행.
 *
 * 잡은 `render(archive, helpers)` 로 **내용만** 만들고, 파일 경로·인덱스·검색색인·
 * RSS·대시보드는 플랫폼이 만듭니다. LLM 이 HTML 을 직접 쓰지 않는 것과 같은 이유로,
 * 잡도 파일 배치를 직접 결정하지 않습니다 — 그래야 나중에 사이트 구조를 한 번에 바꿀 수 있습니다.
 *
 * 발행 루트는 `docs/` 고정입니다. GitHub Pages 가 브랜치 소스로
 * `/` 와 `/docs` 만 지원하기 때문입니다.
 */

/** 잡의 전체 아카이브를 최신순으로 로드 */
export function loadArchive(job) {
  const dir = P.archive(job);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f))
    .sort((a, b) => b.localeCompare(a))
    .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
}

/** 한 잡의 페이지 전체를 다시 생성 */
export async function publishJob({ entry, log }) {
  const { name, meta, mod } = entry;
  const pubPath = meta.publish.path ?? name;
  const outDir = ensureDir(P.siteJob(pubPath));

  const archive = loadArchive(name);
  if (!archive.length) {
    log?.warn(`${name}: 아카이브가 비어 있어 발행할 것이 없습니다.`);
    return { pages: 0 };
  }

  const helpers = { escapeHtml, layout: (o) => layout({ ...o, relRoot: o.relRoot ?? '../../..' }) };
  const rendered = await mod.render(archive, helpers);

  // 잡이 돌려준 파일들을 그대로 씁니다 (경로는 잡 발행 디렉토리 기준)
  let pages = 0;
  for (const [rel, content] of Object.entries(rendered.files ?? {})) {
    const full = path.join(outDir, rel);
    ensureDir(path.dirname(full));
    fs.writeFileSync(full, content);
    pages++;
  }

  // 플랫폼이 관리하는 인덱스 메타
  const index = {
    job: name,
    label: meta.description || name,
    path: pubPath,
    updatedAt: new Date().toISOString(),
    entries: rendered.index ?? [],
  };
  fs.writeFileSync(path.join(outDir, '_index.json'), JSON.stringify(index, null, 2));

  log?.ok(`${name}: ${pages}개 페이지 발행 → docs/${pubPath}/`);
  await publishSite({ log });
  return { pages };
}

/** 잡 전체를 훑어 루트 대시보드와 공용 자산을 생성 */
export async function publishSite({ log } = {}) {
  const site = ensureDir(P.site);
  ensureDir(path.join(site, 'assets'));

  // GitHub Pages 의 Jekyll 처리 방지 (_index.json 같은 밑줄 파일이 무시되지 않게)
  fs.writeFileSync(path.join(site, '.nojekyll'), '');

  // 각 잡의 _index.json 수집
  const indexes = [];
  for (const dir of fs.readdirSync(site, { withFileTypes: true })) {
    if (!dir.isDirectory() || dir.name === 'assets') continue;
    const f = path.join(site, dir.name, '_index.json');
    if (fs.existsSync(f)) {
      try {
        indexes.push(JSON.parse(fs.readFileSync(f, 'utf8')));
      } catch {
        /* 손상된 인덱스는 무시 */
      }
    }
  }

  fs.writeFileSync(path.join(site, 'index.html'), renderDashboard(indexes));
  log?.ok(`루트 대시보드 갱신 (잡 ${indexes.length}개)`);
  return { jobs: indexes.length };
}

// ── 공용 레이아웃 ─────────────────────────────────────────────────────
export function layout({ title, description, body, relRoot = '.', extraHead = '' }) {
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description ?? '')}">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description ?? '')}">
<link rel="stylesheet" href="${relRoot}/assets/style.css">
${extraHead}
</head>
<body>
<header class="site">
  <a class="brand" href="${relRoot}/index.html">Automation</a>
  <nav><a href="${relRoot}/index.html">전체</a></nav>
</header>
<main>
${body}
</main>
<footer class="site"><span>자동 생성 · Claude Code</span></footer>
</body>
</html>`;
}

function renderDashboard(indexes) {
  if (!indexes.length) {
    return layout({
      title: 'Automation',
      description: '자동화 대시보드',
      body: '<section class="day-head"><h1>Automation</h1><p class="note">아직 발행된 잡이 없습니다.</p></section>',
    });
  }

  const cards = indexes
    .sort((a, b) => (b.entries[0]?.date ?? '').localeCompare(a.entries[0]?.date ?? ''))
    .map((ix) => {
      const latest = ix.entries[0];
      const recent = ix.entries
        .slice(0, 7)
        .map(
          (e) =>
            `<li><a href="./${escapeHtml(ix.path)}/${e.href}"><time>${escapeHtml(e.date)}</time><span>${escapeHtml(e.title ?? '')}</span>${e.count ? `<em>${e.count}건</em>` : ''}</a></li>`,
        )
        .join('');
      return `<article class="card">
  <div class="card-head"><span class="num">${escapeHtml(ix.job)}</span></div>
  <h2><a href="./${escapeHtml(ix.path)}/index.html">${escapeHtml(ix.label)}</a></h2>
  ${latest ? `<p class="tldr">${escapeHtml(latest.title ?? '')}</p>` : ''}
  <ul class="daylist">${recent}</ul>
  <div class="meta"><span>${ix.entries.length}일치 기록</span><a class="secondary" href="./${escapeHtml(ix.path)}/index.html">열기 →</a></div>
</article>`;
    })
    .join('\n');

  return layout({
    title: 'Automation',
    description: '개인 자동화 대시보드',
    body: `<section class="day-head">
  <h1>Automation</h1>
  <p class="note">잡 ${indexes.length}개가 매일 결과를 여기에 기록합니다.</p>
</section>
<section class="cards">${cards}</section>`,
  });
}
