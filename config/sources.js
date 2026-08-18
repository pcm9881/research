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
  // 참고: 2026-08 셋업 시점에 web.dev / Chrome Developers 의 static feed 는
  // 최신 글이 5~6월에 멈춰 있었습니다. 켜두는 비용은 HTTP 요청 1회뿐이고
  // 발행이 재개되면 자동으로 잡히므로 그대로 둡니다. 2주 뒤에도 0건이면 끄세요.
  {
    id: 'webdev-google',
    label: 'web.dev',
    type: 'rss',
    enabled: true,
    weight: 1.2,
    topics: ['web'],
    max: 8,
    maxAgeHours: 168,
    url: 'https://web.dev/static/blog/feed.xml',
  },
  {
    id: 'chrome-dev',
    label: 'Chrome Developers',
    type: 'rss',
    enabled: true,
    weight: 1.1,
    topics: ['web'],
    max: 8,
    maxAgeHours: 168,
    url: 'https://developer.chrome.com/static/blog/feed.xml',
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
    id: 'react',
    label: 'React Blog',
    type: 'rss',
    enabled: false, // 발행 빈도가 낮아 켜둬도 대부분 빈손
    weight: 1.3,
    topics: ['web'],
    max: 3,
    maxAgeHours: 168,
    url: 'https://react.dev/rss.xml',
  },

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

  // ─── 한국 기술블로그 (Phase 2 후보) ────────────────────────────────────
  {
    id: 'toss-tech',
    label: '토스 기술블로그',
    type: 'rss',
    enabled: false,
    weight: 1.1,
    topics: ['kr', 'web'],
    max: 4,
    lang: 'ko',
    maxAgeHours: 168,
    url: 'https://toss.tech/rss.xml',
  },
  {
    id: 'woowahan',
    label: '우아한형제들 기술블로그',
    type: 'rss',
    enabled: false,
    weight: 1.0,
    topics: ['kr', 'web'],
    max: 4,
    lang: 'ko',
    maxAgeHours: 168,
    url: 'https://techblog.woowahan.com/feed/',
  },
];

export const enabledSources = () => sources.filter((s) => s.enabled);
