import { fetchWithRetry } from '../../../core/util.js';

/**
 * GitHub 은 trending 공식 API 가 없습니다. Search API 로 "최근 생성 + 스타 급증"
 * 리포를 근사합니다. 스크래핑보다 훨씬 안정적입니다.
 */
export async function collect(cfg) {
  const since = new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10);
  const out = [];

  for (const lang of cfg.languages ?? ['']) {
    const q = [`created:>${since}`, 'stars:>80', lang ? `language:${lang}` : '']
      .filter(Boolean)
      .join(' ');
    const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=6`;

    const headers = { accept: 'application/vnd.github+json' };
    if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

    try {
      const res = await fetchWithRetry(url, { headers });
      const data = await res.json();
      for (const r of data.items ?? []) {
        out.push({
          title: `${r.full_name} — ${r.description ?? ''}`.trim(),
          url: r.html_url,
          author: r.owner?.login,
          published_at: r.created_at,
          signals: { points: r.stargazers_count ?? 0, comments: r.forks_count ?? 0 },
          raw_summary: [r.description, r.topics?.length ? `topics: ${r.topics.join(', ')}` : '']
            .filter(Boolean)
            .join('\n'),
          extra: { language: r.language, stars: r.stargazers_count },
        });
      }
    } catch (err) {
      // 언어 하나가 실패해도 나머지는 계속
      console.warn(`  github-trending(${lang || 'all'}) 실패: ${err.message}`);
    }
  }

  // 같은 리포가 여러 언어 쿼리에 중복 등장할 수 있음
  const seen = new Set();
  return out
    .filter((r) => (seen.has(r.url) ? false : seen.add(r.url)))
    .sort((a, b) => (b.signals.points ?? 0) - (a.signals.points ?? 0))
    .slice(0, cfg.max ?? 12);
}
