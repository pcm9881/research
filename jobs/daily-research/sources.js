/**
 * 수집 소스 정의.
 *
 * Phase 1은 의도적으로 좁게 시작합니다. 2주 돌려보고 실제로 안 읽는 소스를
 * 걷어낸 뒤 늘리세요. 소스 30개짜리 완벽한 설계보다 8개짜리 매일 도착하는
 * 다이제스트가 훨씬 많은 걸 알려줍니다.
 *
 * enabled: false 로 꺼둔 것들은 Phase 2 후보입니다.
 *
 * 필드
 *   type     수집 어댑터 (hackernews | rss | reddit | arxiv | github-trending)
 *   weight   스코어 배수. 신뢰하는 소스일수록 높게
 *   topics   이 소스가 기본으로 부여하는 태그 (ai | web | trend | kr | tool)
 *   max      이 소스에서 후보로 넘길 최대 건수
 */

export const sources = [
  // ─── 종합 ────────────────────────────────────────────────────────────
  {
    id: 'hackernews',
    label: 'Hacker News',
    type: 'hackernews',
    enabled: true,
    weight: 1.0,
    topics: ['trend'],
    max: 40,
    // 이 점수 미만은 아예 버립니다. 노이즈 컷의 90%가 여기서 일어납니다.
    minPoints: 120,
  },
  {
    id: 'lobsters',
    label: 'Lobste.rs',
    type: 'rss',
    enabled: true,
    weight: 1.1, // HN보다 신호 대 잡음비가 좋습니다
    topics: ['trend'],
    max: 15,
    url: 'https://lobste.rs/rss',
  },

  // ─── 한국어 (번역 불필요) ──────────────────────────────────────────────
  {
    id: 'geeknews',
    label: 'GeekNews',
    type: 'rss',
    enabled: true,
    weight: 1.2,
    topics: ['kr', 'trend'],
    max: 20,
    lang: 'ko',
    url: 'https://feeds.feedburner.com/geeknews-feed',
  },

  // ─── AI ─────────────────────────────────────────────────────────────
  {
    id: 'simonwillison',
    label: 'Simon Willison',
    type: 'rss',
    enabled: true,
    weight: 1.4, // LLM 실무 관점 밀도가 가장 높은 단일 소스
    topics: ['ai'],
    max: 8,
    maxAgeHours: 168,
    url: 'https://simonwillison.net/atom/everything/',
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    type: 'rss',
    // Anthropic 은 공개 RSS 를 제공하지 않습니다 (rss.xml, news/feed.xml 전부 404).
    // 릴리스는 Hacker News + Simon Willison 이 거의 놓치지 않고 잡아줍니다.
    // interests.watchlist 의 'claude code' 항목도 안전망 역할을 합니다.
    enabled: false,
    weight: 1.5,
    topics: ['ai'],
    max: 6,
    url: 'https://www.anthropic.com/rss.xml',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    type: 'rss',
    enabled: true,
    weight: 1.3,
    topics: ['ai'],
    max: 6,
    maxAgeHours: 168,
    url: 'https://openai.com/news/rss.xml',
  },
  {
    id: 'smol-ai-news',
    label: 'AI News (smol.ai)',
    type: 'rss',
    enabled: true,
    weight: 1.2, // 이미 큐레이션된 일간 AI 다이제스트 — 커버리지 안전망
    topics: ['ai'],
    max: 3,
    url: 'https://news.smol.ai/rss.xml',
  },
  {
    id: 'huggingface-blog',
    label: 'Hugging Face',
    type: 'rss',
    enabled: true,
    weight: 1.1,
    topics: ['ai'],
    max: 6,
    maxAgeHours: 168,
    url: 'https://huggingface.co/blog/feed.xml',
  },
  {
    id: 'arxiv-ai',
    label: 'arXiv cs.AI/cs.CL',
    type: 'arxiv',
    enabled: false, // 양이 많아 후순위. Phase 2에서 HF Papers와 교차 필터링 권장
    weight: 0.6,
    topics: ['ai', 'paper'],
    max: 10,
    categories: ['cs.AI', 'cs.CL', 'cs.LG'],
  },

  // ─── Web Development ────────────────────────────────────────────────
  // 2026-08-18 에 후보 피드 25개의 최신 발행일을 실측해서 정리했습니다.
  // 판정 기준: 최신 글이 3주 이내면 살림, 2개월 넘으면 버림.
  // 다시 점검할 때는 curl 로 <pubDate>/<updated> 최신값만 보면 됩니다.
  {
    id: 'react',
    label: 'React Blog',
    type: 'rss',
    enabled: true, // 실측 2026-08-17 발행 — "빈도 낮다"던 앞선 판단이 틀렸습니다
    weight: 1.4,   // 공식 발표라 드물지만 나오면 중요
    topics: ['web'],
    max: 4,
    maxAgeHours: 336,
    url: 'https://react.dev/rss.xml',
  },
  {
    id: 'nodejs',
    label: 'Node.js',
    type: 'rss',
    enabled: true,
    weight: 1.2,
    topics: ['web', 'infra'],
    max: 5,
    maxAgeHours: 336,
    url: 'https://nodejs.org/en/feed/blog.xml',
  },
  {
    id: 'typescript',
    label: 'TypeScript',
    type: 'rss',
    enabled: true,
    weight: 1.3,
    topics: ['web'],
    max: 4,
    maxAgeHours: 504, // 릴리스 주기가 길어 3주까지 허용
    url: 'https://devblogs.microsoft.com/typescript/feed/',
  },
  {
    id: 'webkit',
    label: 'WebKit',
    type: 'rss',
    enabled: true,
    weight: 1.2, // 브라우저 엔진·표준 동향
    topics: ['web'],
    max: 4,
    maxAgeHours: 336,
    url: 'https://webkit.org/feed/',
  },
  {
    id: 'deno',
    label: 'Deno',
    type: 'rss',
    enabled: true,
    weight: 1.0,
    topics: ['web', 'tool'],
    max: 4,
    maxAgeHours: 168,
    url: 'https://deno.com/feed',
  },
  {
    id: 'bun',
    label: 'Bun',
    type: 'rss',
    enabled: true,
    weight: 1.0,
    topics: ['web', 'tool'],
    max: 4,
    maxAgeHours: 168,
    url: 'https://bun.sh/rss.xml',
  },
  {
    id: 'jsweekly',
    label: 'JavaScript Weekly',
    type: 'rss',
    enabled: true,
    weight: 1.3, // 이미 사람이 큐레이션한 주간지 — 신호 대 잡음비가 높음
    topics: ['web'],
    max: 3,
    maxAgeHours: 336,
    url: 'https://javascriptweekly.com/rss',
  },
  {
    id: 'frontend-focus',
    label: 'Frontend Focus',
    type: 'rss',
    enabled: true,
    weight: 1.2,
    topics: ['web'],
    max: 3,
    maxAgeHours: 336,
    url: 'https://frontendfoc.us/rss',
  },
  {
    id: 'css-tricks',
    label: 'CSS-Tricks',
    type: 'rss',
    enabled: true,
    weight: 1.0,
    topics: ['web'],
    max: 5,
    maxAgeHours: 168,
    url: 'https://css-tricks.com/feed/',
  },
  {
    id: 'smashing',
    label: 'Smashing Magazine',
    type: 'rss',
    enabled: true,
    weight: 0.9,
    topics: ['web'],
    max: 4,
    maxAgeHours: 168,
    url: 'https://www.smashingmagazine.com/feed/',
  },
  {
    id: 'svelte',
    label: 'Svelte',
    type: 'rss',
    enabled: true,
    weight: 0.9,
    topics: ['web'],
    max: 3,
    maxAgeHours: 336,
    url: 'https://svelte.dev/blog/rss.xml',
  },
  {
    id: 'vercel',
    label: 'Vercel',
    type: 'rss',
    enabled: true,
    weight: 1.0,
    topics: ['web'],
    max: 5,
    maxAgeHours: 168,
    url: 'https://vercel.com/atom',
  },
  {
    id: 'cloudflare',
    label: 'Cloudflare Blog',
    type: 'rss',
    enabled: true,
    weight: 1.0,
    topics: ['web', 'infra'],
    max: 6,
    maxAgeHours: 168,
    url: 'https://blog.cloudflare.com/rss/',
  },
  {
    id: 'astro',
    label: 'Astro',
    type: 'rss',
    enabled: false, // 실측 12일 전 — 느린 편이라 일단 대기
    weight: 0.8,
    topics: ['web'],
    max: 3,
    maxAgeHours: 336,
    url: 'https://astro.build/rss.xml',
  },

  // ─── 실측 결과 죽어 있어 끈 것들 (2026-08-18) ──────────────────────────
  // 되살아나면 다시 켜세요. 판단 근거를 남겨두는 게 재조사 비용을 줄입니다.
  { id: 'webdev-google', label: 'web.dev', type: 'rss', enabled: false,
    weight: 1.2, topics: ['web'], max: 8, maxAgeHours: 168,
    url: 'https://web.dev/static/blog/feed.xml' },          // 최신 2026-05-29
  { id: 'chrome-dev', label: 'Chrome Developers', type: 'rss', enabled: false,
    weight: 1.1, topics: ['web'], max: 8, maxAgeHours: 168,
    url: 'https://developer.chrome.com/static/blog/feed.xml' }, // 최신 2026-06-22
  { id: 'mdn', label: 'MDN Blog', type: 'rss', enabled: false,
    weight: 1.1, topics: ['web'], max: 4, maxAgeHours: 336,
    url: 'https://developer.mozilla.org/en-US/blog/rss.xml' },  // 최신 2026-06-15
  { id: 'tailwind', label: 'Tailwind CSS', type: 'rss', enabled: false,
    weight: 0.9, topics: ['web'], max: 3, maxAgeHours: 336,
    url: 'https://tailwindcss.com/feeds/feed.xml' },        // 최신 2026-05-08
  { id: 'v8', label: 'V8', type: 'rss', enabled: false,
    weight: 1.1, topics: ['web'], max: 3, maxAgeHours: 336,
    url: 'https://v8.dev/blog.atom' },                      // 최신 2025-08-04 (1년 전)

  // ─── 트렌드 ──────────────────────────────────────────────────────────
  {
    id: 'github-trending',
    label: 'GitHub Trending',
    type: 'github-trending',
    enabled: true,
    weight: 0.9,
    topics: ['trend', 'tool'],
    max: 12,
    languages: ['', 'typescript', 'python', 'rust'], // '' = 전체
    since: 'daily',
  },
  {
    id: 'reddit-localllama',
    label: 'r/LocalLLaMA',
    type: 'reddit',
    enabled: true,
    weight: 0.8,
    topics: ['ai'],
    max: 8,
    subreddit: 'LocalLLaMA',
    window: 'day', // day | week
    // minScore 는 RSS 경로에서는 동작하지 않습니다 (reddit.js 주석 참고)
  },
  {
    id: 'reddit-webdev',
    label: 'r/webdev',
    type: 'reddit',
    enabled: false,
    weight: 0.6,
    topics: ['web'],
    max: 6,
    subreddit: 'webdev',
    window: 'week',
  },

  // ─── 한국 기술블로그 (2026-08-18 실측) ────────────────────────────────
  // 이미 한국어라 번역 단계를 건너뜁니다(lang: 'ko').
  {
    id: 'toss-tech', label: '토스 기술블로그', type: 'rss', enabled: true,
    weight: 1.2, topics: ['kr', 'web'], max: 4, lang: 'ko',
    maxAgeHours: 336, url: 'https://toss.tech/rss.xml',              // 최신 당일
  },
  {
    id: 'line-tech', label: 'LY(라인) 기술블로그', type: 'rss', enabled: true,
    weight: 1.0, topics: ['kr', 'web'], max: 4, lang: 'ko',
    maxAgeHours: 336, url: 'https://techblog.lycorp.co.jp/ko/feed/index.xml',
  },
  {
    id: 'daangn', label: '당근 기술블로그', type: 'rss', enabled: true,
    weight: 1.0, topics: ['kr', 'web'], max: 3, lang: 'ko',
    maxAgeHours: 336, url: 'https://medium.com/feed/daangn',
  },
  {
    id: 'naver-d2', label: '네이버 D2', type: 'rss', enabled: true,
    weight: 1.0, topics: ['kr', 'web'], max: 3, lang: 'ko',
    maxAgeHours: 336, url: 'https://d2.naver.com/d2.atom',
  },
  {
    id: 'woowahan', label: '우아한형제들 기술블로그', type: 'rss', enabled: true,
    weight: 1.0, topics: ['kr', 'web'], max: 3, lang: 'ko',
    maxAgeHours: 504, url: 'https://techblog.woowahan.com/feed/',    // 12일 주기
  },
  {
    id: 'kakao', label: '카카오 기술블로그', type: 'rss', enabled: true,
    weight: 0.9, topics: ['kr', 'web'], max: 3, lang: 'ko',
    maxAgeHours: 504, url: 'https://tech.kakao.com/feed/',
  },
];

export const enabledSources = () => sources.filter((s) => s.enabled);
