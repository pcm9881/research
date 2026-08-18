import { escapeHtml } from '../lib/util.js';

const TOPIC_LABEL = {
  ai: 'AI',
  web: 'Web',
  trend: 'Trend',
  tool: 'Tool',
  infra: 'Infra',
  paper: 'Paper',
  kr: '국내',
};

const DEPTH_LABEL = { skim: '훑기', read: '읽기', deep: '정독' };

function layout({ title, description, body, relRoot = '.' }) {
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
<link rel="alternate" type="application/rss+xml" title="Daily Research" href="${relRoot}/feed.xml">
</head>
<body>
<header class="site">
  <a class="brand" href="${relRoot}/index.html">Daily&nbsp;Research</a>
  <nav>
    <a href="${relRoot}/archive.html">아카이브</a>
    <a href="${relRoot}/search.html">검색</a>
    <a href="${relRoot}/feed.xml">RSS</a>
  </nav>
</header>
<main>
${body}
</main>
<footer class="site">
  <span>매일 아침 자동 생성 · Claude Code</span>
</footer>
</body>
</html>`;
}

function topicChips(topics = []) {
  return topics
    .map((t) => `<span class="chip chip-${escapeHtml(t)}">${escapeHtml(TOPIC_LABEL[t] ?? t)}</span>`)
    .join('');
}

function itemCard(item, i) {
  const meta = [
    item.source,
    item.reading_minutes ? `${item.reading_minutes}분` : null,
    DEPTH_LABEL[item.depth],
  ]
    .filter(Boolean)
    .map((m) => `<span>${escapeHtml(m)}</span>`)
    .join('<i>·</i>');

  const points = (item.points ?? []).length
    ? `<ul class="points">${item.points.map((p) => `<li>${escapeHtml(p)}</li>`).join('')}</ul>`
    : '';

  const quote =
    item.quote?.ko || item.quote?.original
      ? `<blockquote>
      ${item.quote.ko ? `<p class="q-ko">${escapeHtml(item.quote.ko)}</p>` : ''}
      ${item.quote.original ? `<p class="q-en">${escapeHtml(item.quote.original)}</p>` : ''}
    </blockquote>`
      : '';

  const discussion = item.discussion_url
    ? `<a class="secondary" href="${escapeHtml(item.discussion_url)}" target="_blank" rel="noopener">토론 →</a>`
    : '';

  return `<article class="card depth-${escapeHtml(item.depth)}" id="item-${i + 1}">
  <div class="card-head">
    <span class="num">${String(i + 1).padStart(2, '0')}</span>
    <div class="chips">${topicChips(item.topics)}</div>
  </div>
  <h2><a href="${escapeHtml(item.url)}" target="_blank" rel="noopener">${escapeHtml(item.title_ko)}</a></h2>
  ${item.title_original && item.title_original !== item.title_ko ? `<p class="orig">${escapeHtml(item.title_original)}</p>` : ''}
  <p class="tldr">${escapeHtml(item.tldr)}</p>
  ${points}
  <div class="why"><strong>왜 중요한가</strong><p>${escapeHtml(item.why_it_matters)}</p></div>
  ${quote}
  <div class="meta">${meta}${discussion}</div>
</article>`;
}

/** 일별 페이지 */
export function renderDay(digest, { relRoot = '../..' } = {}) {
  const items = digest.items.map(itemCard).join('\n');

  const also = digest.also_noted?.length
    ? `<section class="also">
    <h3>그 외 기록</h3>
    <ul>${digest.also_noted
      .map(
        (a) =>
          `<li><a href="${escapeHtml(a.url)}" target="_blank" rel="noopener">${escapeHtml(a.title_ko)}</a>${a.source ? `<span class="src">${escapeHtml(a.source)}</span>` : ''}</li>`,
      )
      .join('')}</ul>
  </section>`
    : '';

  const failures = digest.failures?.length
    ? `<p class="failures">수집 실패: ${digest.failures.map((f) => escapeHtml(f.source)).join(', ')}</p>`
    : '';

  const body = `
<section class="day-head">
  <time datetime="${escapeHtml(digest.date)}">${escapeHtml(formatDate(digest.date))}</time>
  <h1>${escapeHtml(digest.headline || '오늘의 리서치')}</h1>
  ${digest.curation_note ? `<p class="note">${escapeHtml(digest.curation_note)}</p>` : ''}
</section>
<section class="cards">
${items}
</section>
${also}
${failures}`;

  return layout({
    title: `${digest.date} · Daily Research`,
    description: digest.headline,
    body,
    relRoot,
  });
}

/** 인덱스 — 최신 다이제스트 전문 + 최근 목록 */
export function renderIndex(latest, recent) {
  const list = recent
    .map(
      (d) =>
        `<li><a href="./${d.date.slice(0, 4)}/${d.date.slice(5, 7)}/${d.date.slice(8, 10)}.html">
      <time>${escapeHtml(d.date)}</time>
      <span>${escapeHtml(d.headline || '')}</span>
      <em>${d.count}건</em>
    </a></li>`,
    )
    .join('');

  const body = `
<section class="day-head">
  <time datetime="${escapeHtml(latest.date)}">${escapeHtml(formatDate(latest.date))}</time>
  <h1>${escapeHtml(latest.headline || '오늘의 리서치')}</h1>
  ${latest.curation_note ? `<p class="note">${escapeHtml(latest.curation_note)}</p>` : ''}
</section>
<section class="cards">
${latest.items.map(itemCard).join('\n')}
</section>
<section class="recent">
  <h3>지난 기록</h3>
  <ul class="daylist">${list}</ul>
  <a class="more" href="./archive.html">전체 아카이브 →</a>
</section>`;

  return layout({ title: 'Daily Research', description: latest.headline, body, relRoot: '.' });
}

export function renderArchive(all) {
  const byYearMonth = new Map();
  for (const d of all) {
    const key = d.date.slice(0, 7);
    if (!byYearMonth.has(key)) byYearMonth.set(key, []);
    byYearMonth.get(key).push(d);
  }

  const sections = [...byYearMonth.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(
      ([month, days], i) => `<details ${i === 0 ? 'open' : ''}>
    <summary>${escapeHtml(month.replace('-', '년 '))}월 <em>${days.length}일</em></summary>
    <ul class="daylist">${days
      .map(
        (d) =>
          `<li><a href="./${d.date.slice(0, 4)}/${d.date.slice(5, 7)}/${d.date.slice(8, 10)}.html">
        <time>${escapeHtml(d.date)}</time><span>${escapeHtml(d.headline || '')}</span><em>${d.count}건</em>
      </a></li>`,
      )
      .join('')}</ul>
  </details>`,
    )
    .join('\n');

  return layout({
    title: '아카이브 · Daily Research',
    description: `${all.length}일치 기록`,
    body: `<section class="day-head"><h1>아카이브</h1><p class="note">${all.length}일 · 총 ${all.reduce((s, d) => s + d.count, 0)}건</p></section>${sections}`,
    relRoot: '.',
  });
}

/** 클라이언트 검색 — search-index.json 을 로드해 필터링. 의존성 없음. */
export function renderSearch() {
  const body = `
<section class="day-head">
  <h1>검색</h1>
  <p class="note">제목·요약·핵심 내용을 전부 뒤집니다. 6개월 뒤 "그 글 뭐였지"를 위한 페이지.</p>
</section>
<input id="q" type="search" placeholder="예: agent, streaming, 벤치마크…" autofocus autocomplete="off">
<p id="stat" class="note"></p>
<div id="results" class="cards"></div>
<script>
let INDEX = [];
const $q = document.getElementById('q');
const $r = document.getElementById('results');
const $s = document.getElementById('stat');

fetch('./search-index.json').then(r => r.json()).then(d => {
  INDEX = d;
  $s.textContent = d.length + '건 색인됨';
  if ($q.value) run();
});

function esc(s){ return String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }

function run() {
  const terms = $q.value.trim().toLowerCase().split(/\\s+/).filter(Boolean);
  if (!terms.length) { $r.innerHTML = ''; $s.textContent = INDEX.length + '건 색인됨'; return; }
  const hits = INDEX.filter(it => terms.every(t => it.h.includes(t))).slice(0, 60);
  $s.textContent = hits.length + '건 검색됨';
  $r.innerHTML = hits.map(it => \`<article class="card compact">
    <div class="card-head"><span class="date">\${esc(it.d)}</span></div>
    <h2><a href="\${esc(it.u)}" target="_blank" rel="noopener">\${esc(it.t)}</a></h2>
    <p class="tldr">\${esc(it.s)}</p>
    <div class="meta"><a class="secondary" href="./\${it.d.slice(0,4)}/\${it.d.slice(5,7)}/\${it.d.slice(8,10)}.html">그날의 다이제스트 →</a></div>
  </article>\`).join('');
}

let timer;
$q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 120); });
</script>`;

  return layout({ title: '검색 · Daily Research', description: '전체 기록 검색', body, relRoot: '.' });
}

export function renderFeed(all, baseUrl) {
  const entries = all
    .slice(0, 30)
    .map(
      (d) => `  <item>
    <title>${escapeHtml(d.date)} — ${escapeHtml(d.headline || '')}</title>
    <link>${escapeHtml(`${baseUrl}/${d.date.slice(0, 4)}/${d.date.slice(5, 7)}/${d.date.slice(8, 10)}.html`)}</link>
    <guid isPermaLink="true">${escapeHtml(`${baseUrl}/${d.date.slice(0, 4)}/${d.date.slice(5, 7)}/${d.date.slice(8, 10)}.html`)}</guid>
    <pubDate>${new Date(`${d.date}T09:00:00+09:00`).toUTCString()}</pubDate>
    <description>${escapeHtml((d.titles ?? []).join(' · '))}</description>
  </item>`,
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <title>Daily Research</title>
  <link>${escapeHtml(baseUrl)}</link>
  <description>매일 아침 AI·웹개발·트렌드 큐레이션</description>
  <language>ko</language>
${entries}
</channel></rss>`;
}

function formatDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const day = ['일', '월', '화', '수', '목', '금', '토'][new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${y}년 ${m}월 ${d}일 (${day})`;
}
