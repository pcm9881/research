import { escapeHtml, truncate } from '../../core/util.js';
import { layout } from '../../core/publish.js';

/**
 * 이 잡의 표현 계층. 파일 경로는 플랫폼(core/publish.js)이 결정하고
 * 여기서는 상대 경로와 내용만 만듭니다.
 */

const TOPIC_LABEL = { ai: 'AI', web: 'Web', trend: 'Trend', tool: 'Tool', infra: 'Infra', paper: 'Paper', kr: '국내' };
const DEPTH_LABEL = { skim: '훑기', read: '읽기', deep: '정독' };
const DEPTH_EMOJI = { skim: '·', read: '◆', deep: '★' };

// ── 발행 ──────────────────────────────────────────────────────────────
export function renderSite(archive, helpers) {
  const files = {};
  const index = [];

  for (const d of archive) {
    const [y, m, day] = d.date.split('-');
    files[`${y}/${m}/${day}.html`] = renderDay(d, '../../..');
    index.push({
      date: d.date,
      href: `${y}/${m}/${day}.html`,
      title: d.headline ?? '',
      count: d.items.length,
    });
  }

  const summaries = archive.map((d) => ({
    date: d.date,
    headline: d.headline,
    count: d.items.length,
  }));

  files['index.html'] = renderIndex(archive[0], summaries.slice(0, 20));
  files['archive.html'] = renderArchive(summaries);
  files['search.html'] = renderSearch();
  files['feed.xml'] = renderFeed(archive, process.env.SITE_BASE_URL ?? '');

  // 6개월 뒤 "그 글 뭐였지" 를 위한 색인. 이게 이 잡의 진짜 가치입니다.
  files['search-index.json'] = JSON.stringify(
    archive.flatMap((d) =>
      d.items.map((it) => ({
        d: d.date,
        t: it.title_ko,
        u: it.url,
        s: it.tldr,
        h: [it.title_ko, it.title_original, it.tldr, it.why_it_matters, ...(it.points ?? []), ...(it.topics ?? [])]
          .filter(Boolean)
          .join(' ')
          .toLowerCase(),
      })),
    ),
  );

  return { files, index };
}

const chips = (topics = []) =>
  topics.map((t) => `<span class="chip">${escapeHtml(TOPIC_LABEL[t] ?? t)}</span>`).join('');

function itemCard(item, i) {
  const meta = [item.source, item.reading_minutes ? `${item.reading_minutes}분` : null, DEPTH_LABEL[item.depth]]
    .filter(Boolean)
    .map((m) => `<span>${escapeHtml(m)}</span>`)
    .join('<i>·</i>');

  const points = item.points?.length
    ? `<ul class="points">${item.points.map((p) => `<li>${escapeHtml(p)}</li>`).join('')}</ul>`
    : '';

  const quote =
    item.quote?.ko || item.quote?.original
      ? `<blockquote>${item.quote.ko ? `<p class="q-ko">${escapeHtml(item.quote.ko)}</p>` : ''}${item.quote.original ? `<p class="q-en">${escapeHtml(item.quote.original)}</p>` : ''}</blockquote>`
      : '';

  const discussion = item.discussion_url
    ? `<a class="secondary" href="${escapeHtml(item.discussion_url)}" target="_blank" rel="noopener">토론 →</a>`
    : '';

  return `<article class="card depth-${escapeHtml(item.depth)}" id="item-${i + 1}">
  <div class="card-head"><span class="num">${String(i + 1).padStart(2, '0')}</span><div class="chips">${chips(item.topics)}</div></div>
  <h2><a href="${escapeHtml(item.url)}" target="_blank" rel="noopener">${escapeHtml(item.title_ko)}</a></h2>
  ${item.title_original && item.title_original !== item.title_ko ? `<p class="orig">${escapeHtml(item.title_original)}</p>` : ''}
  <p class="tldr">${escapeHtml(item.tldr)}</p>
  ${points}
  <div class="why"><strong>왜 중요한가</strong><p>${escapeHtml(item.why_it_matters)}</p></div>
  ${quote}
  <div class="meta">${meta}${discussion}</div>
</article>`;
}

function dayBody(d) {
  const also = d.also_noted?.length
    ? `<section class="also"><h3>그 외 기록</h3><ul>${d.also_noted
        .map(
          (a) =>
            `<li><a href="${escapeHtml(a.url)}" target="_blank" rel="noopener">${escapeHtml(a.title_ko)}</a>${a.source ? `<span class="src">${escapeHtml(a.source)}</span>` : ''}</li>`,
        )
        .join('')}</ul></section>`
    : '';

  const failures = d.failures?.length
    ? `<p class="failures">수집 실패: ${d.failures.map((f) => escapeHtml(f.source)).join(', ')}</p>`
    : '';

  return `<section class="day-head">
  <time datetime="${escapeHtml(d.date)}">${escapeHtml(formatDate(d.date))}</time>
  <h1>${escapeHtml(d.headline || '오늘의 리서치')}</h1>
  ${d.curation_note ? `<p class="note">${escapeHtml(d.curation_note)}</p>` : ''}
</section>
<section class="cards">${d.items.map(itemCard).join('\n')}</section>
${also}${failures}`;
}

const renderDay = (d, relRoot) =>
  layout({ title: `${d.date} · 리서치`, description: d.headline, body: dayBody(d), relRoot });

function renderIndex(latest, recent) {
  const list = recent
    .map(
      (d) =>
        `<li><a href="./${d.date.slice(0, 4)}/${d.date.slice(5, 7)}/${d.date.slice(8, 10)}.html"><time>${escapeHtml(d.date)}</time><span>${escapeHtml(d.headline ?? '')}</span><em>${d.count}건</em></a></li>`,
    )
    .join('');

  return layout({
    title: '데일리 리서치',
    description: latest.headline,
    relRoot: '..',
    body: `${dayBody(latest)}
<section class="recent"><h3>지난 기록</h3><ul class="daylist">${list}</ul>
<a class="more" href="./archive.html">전체 아카이브 →</a>  <a class="more" href="./search.html">검색 →</a></section>`,
  });
}

function renderArchive(all) {
  const byMonth = new Map();
  for (const d of all) {
    const k = d.date.slice(0, 7);
    if (!byMonth.has(k)) byMonth.set(k, []);
    byMonth.get(k).push(d);
  }
  const sections = [...byMonth.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(
      ([month, days], i) =>
        `<details ${i === 0 ? 'open' : ''}><summary>${escapeHtml(month.replace('-', '년 '))}월 <em>${days.length}일</em></summary><ul class="daylist">${days
          .map(
            (d) =>
              `<li><a href="./${d.date.slice(0, 4)}/${d.date.slice(5, 7)}/${d.date.slice(8, 10)}.html"><time>${escapeHtml(d.date)}</time><span>${escapeHtml(d.headline ?? '')}</span><em>${d.count}건</em></a></li>`,
          )
          .join('')}</ul></details>`,
    )
    .join('\n');

  return layout({
    title: '아카이브 · 리서치',
    description: `${all.length}일치 기록`,
    relRoot: '..',
    body: `<section class="day-head"><h1>아카이브</h1><p class="note">${all.length}일 · 총 ${all.reduce((s, d) => s + d.count, 0)}건</p></section>${sections}`,
  });
}

function renderSearch() {
  return layout({
    title: '검색 · 리서치',
    description: '전체 기록 검색',
    relRoot: '..',
    body: `<section class="day-head"><h1>검색</h1><p class="note">제목·요약·핵심 내용을 전부 뒤집니다.</p></section>
<input id="q" type="search" placeholder="예: agent, streaming, 벤치마크…" autofocus autocomplete="off">
<p id="stat" class="note"></p>
<div id="results" class="cards"></div>
<script>
let INDEX = [];
const $q = document.getElementById('q'), $r = document.getElementById('results'), $s = document.getElementById('stat');
fetch('./search-index.json').then(r => r.json()).then(d => { INDEX = d; $s.textContent = d.length + '건 색인됨'; if ($q.value) run(); })
  .catch(() => { $s.textContent = '색인을 불러올 수 없습니다 (file:// 로 열면 CORS 로 막힙니다)'; });
function esc(s){ return String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }
function run() {
  const terms = $q.value.trim().toLowerCase().split(/\\s+/).filter(Boolean);
  if (!terms.length) { $r.innerHTML = ''; $s.textContent = INDEX.length + '건 색인됨'; return; }
  const hits = INDEX.filter(it => terms.every(t => it.h.includes(t))).slice(0, 60);
  $s.textContent = hits.length + '건 검색됨';
  $r.innerHTML = hits.map(it => '<article class="card compact"><div class="card-head"><span class="num">' + esc(it.d) +
    '</span></div><h2><a href="' + esc(it.u) + '" target="_blank" rel="noopener">' + esc(it.t) +
    '</a></h2><p class="tldr">' + esc(it.s) + '</p><div class="meta"><a class="secondary" href="./' +
    it.d.slice(0,4) + '/' + it.d.slice(5,7) + '/' + it.d.slice(8,10) + '.html">그날의 다이제스트 →</a></div></article>').join('');
}
let timer; $q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 120); });
</script>`,
  });
}

function renderFeed(archive, baseUrl) {
  const base = `${baseUrl}/research`;
  const items = archive
    .slice(0, 30)
    .map((d) => {
      const link = `${base}/${d.date.slice(0, 4)}/${d.date.slice(5, 7)}/${d.date.slice(8, 10)}.html`;
      return `  <item>
    <title>${escapeHtml(d.date)} — ${escapeHtml(d.headline ?? '')}</title>
    <link>${escapeHtml(link)}</link>
    <guid isPermaLink="true">${escapeHtml(link)}</guid>
    <pubDate>${new Date(`${d.date}T09:00:00+09:00`).toUTCString()}</pubDate>
    <description>${escapeHtml(d.items.slice(0, 5).map((i) => i.title_ko).join(' · '))}</description>
  </item>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <title>데일리 리서치</title>
  <link>${escapeHtml(base)}</link>
  <description>매일 아침 AI·웹개발·트렌드 큐레이션</description>
  <language>ko</language>
${items}
</channel></rss>`;
}

function formatDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const day = ['일', '월', '화', '수', '목', '금', '토'][new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${y}년 ${m}월 ${d}일 (${day})`;
}

// ── Slack ─────────────────────────────────────────────────────────────
const HEADLINE_COUNT = 5;
const escMrkdwn = (s = '') => String(s).replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]);

/** 주제 필터를 적용해 이 대상에 맞는 메시지를 만듭니다. */
export function slackPayload(result, target) {
  const topics = target.topics;
  const items =
    !topics || topics.includes('*')
      ? result.items
      : result.items.filter((it) => (it.topics ?? []).some((t) => topics.includes(t)));

  if (!items.length) return null; // 플랫폼이 "보낼 내용 없음" 으로 처리

  const base = process.env.SITE_BASE_URL ?? '';
  const dayUrl = base
    ? `${base}/research/${result.date.slice(0, 4)}/${result.date.slice(5, 7)}/${result.date.slice(8, 10)}.html`
    : null;

  const head = items.slice(0, HEADLINE_COUNT);
  const tail = items.slice(HEADLINE_COUNT);

  const line = (it) =>
    `${DEPTH_EMOJI[it.depth] ?? '·'} *<${it.url}|${escMrkdwn(it.title_ko)}>*\n` +
    `${escMrkdwn(truncate(it.tldr, 180))}\n_${escMrkdwn(it.source)}${it.reading_minutes ? ` · ${it.reading_minutes}분` : ''}_`;

  const blocks = [
    { type: 'header', text: { type: 'plain_text', text: `${result.date} 데일리 리서치`, emoji: true } },
    { type: 'section', text: { type: 'mrkdwn', text: `*${escMrkdwn(result.headline)}*` } },
    { type: 'divider' },
  ];
  head.forEach((it, i) => {
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: line(it) } });
    if (i < head.length - 1) blocks.push({ type: 'divider' });
  });
  blocks.push({
    type: 'context',
    elements: [
      {
        type: 'mrkdwn',
        text:
          (tail.length ? `스레드에 ${tail.length}건 더 · ` : '') +
          (dayUrl ? `<${dayUrl}|전체 보기 →>` : '전체 보기: docs/research/'),
      },
    ],
  });

  const threadBlocks = [];
  for (const it of tail) threadBlocks.push({ type: 'section', text: { type: 'mrkdwn', text: line(it) } });
  if (result.also_noted?.length) {
    threadBlocks.push({ type: 'divider' });
    threadBlocks.push({
      type: 'section',
      text: {
        type: 'mrkdwn',
        text:
          '*그 외 기록*\n' +
          result.also_noted.slice(0, 8).map((a) => `• <${a.url}|${escMrkdwn(a.title_ko)}>`).join('\n'),
      },
    });
  }

  return {
    text: `${result.date} 데일리 리서치 — ${result.headline}`,
    blocks,
    threadBlocks,
    threadText: '나머지 항목',
  };
}
