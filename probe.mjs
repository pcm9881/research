import Parser from 'rss-parser';
const parser = new Parser({ timeout: 12000, headers: { 'user-agent': 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' } });
const FEEDS = [
  ['MDN Blog','https://developer.mozilla.org/en-US/blog/rss.xml'],
  ['V8','https://v8.dev/blog.atom'],
  ['WebKit','https://webkit.org/feed/'],
  ['Node.js','https://nodejs.org/en/feed/blog.xml'],
  ['TypeScript','https://devblogs.microsoft.com/typescript/feed/'],
  ['Deno','https://deno.com/feed'],
  ['Bun','https://bun.sh/rss.xml'],
  ['Astro','https://astro.build/rss.xml'],
  ['Svelte','https://svelte.dev/blog/rss.xml'],
  ['Tailwind','https://tailwindcss.com/feeds/feed.xml'],
  ['CSS-Tricks','https://css-tricks.com/feed/'],
  ['Smashing','https://www.smashingmagazine.com/feed/'],
  ['Josh Comeau','https://www.joshwcomeau.com/rss.xml'],
  ['The Changelog','https://changelog.com/feed'],
  ['JS Weekly','https://javascriptweekly.com/rss'],
  ['Frontend Focus','https://frontendfoc.us/rss'],
  ['Bytes','https://bytes.dev/rss.xml'],
  ['React Blog','https://react.dev/rss.xml'],
  ['Chrome Releases','https://chromereleases.googleblog.com/atom.xml'],
  ['LY(라인)','https://techblog.lycorp.co.jp/ko/feed/index.xml'],
  ['토스','https://toss.tech/rss.xml'],
  ['우아한형제들','https://techblog.woowahan.com/feed/'],
  ['카카오','https://tech.kakao.com/feed/'],
  ['당근','https://medium.com/feed/daangn'],
  ['네이버 D2','https://d2.naver.com/d2.atom'],
];
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rj) => setTimeout(() => rj(new Error('timeout')), ms))]);
const now = Date.now();
const out = [];
await Promise.all(FEEDS.map(async ([name, url]) => {
  try {
    const f = await withTimeout(parser.parseURL(url), 15000);
    const dates = (f.items ?? []).map(i => i.isoDate || i.pubDate).filter(Boolean).map(d => +new Date(d)).filter(n => !Number.isNaN(n));
    if (!dates.length) return out.push({ name, url, s: 'no-dates' });
    const newest = Math.max(...dates);
    out.push({ name, url, s: 'ok', age: Math.round((now - newest) / 864e5), n30: dates.filter(d => now - d < 30 * 864e5).length, n90: dates.filter(d => now - d < 90 * 864e5).length });
  } catch (e) { out.push({ name, url, s: 'FAIL', e: e.message.slice(0, 40) }); }
}));
out.sort((a, b) => (a.age ?? 99999) - (b.age ?? 99999));
console.log('판정      최신글   30일  90일   소스');
console.log('─'.repeat(60));
for (const r of out) {
  if (r.s !== 'ok') { console.log(`FAIL      ${'-'.padStart(6)}   ${'-'.padStart(4)}  ${'-'.padStart(4)}   ${r.name}  (${r.e ?? r.s})`); continue; }
  const v = r.age <= 21 ? '살아있음' : r.age <= 60 ? '느림   ' : '죽음   ';
  console.log(`${v}  ${(r.age+'일전').padStart(6)}   ${String(r.n30).padStart(4)}  ${String(r.n90).padStart(4)}   ${r.name}`);
}
console.log('\nURL 목록(살아있음/느림):');
for (const r of out.filter(r => r.s === 'ok' && r.age <= 60)) console.log(`  ${r.name.padEnd(18)} ${r.url}`);
