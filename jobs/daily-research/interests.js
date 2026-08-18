/**
 * 개인화 설정 — 이 파일이 프로젝트의 심장입니다.
 *
 * 2주쯤 돌려보고 "이건 왜 왔지?" 싶은 게 있으면 mute 에, "이건 놓치기 싫다"
 * 싶은 게 있으면 boost 에 넣으세요. Phase 4에서 Slack 이모지 리액션을 읽어
 * 이 파일을 Claude Code 가 자동 튜닝하게 만들 수 있습니다.
 *
 * pattern 은 대소문자 무시 정규식이며 제목 + 요약문에 매칭됩니다.
 */

export const interests = {
  /** 하루에 발행할 항목 수. 12~15가 실제로 읽히는 상한입니다. */
  targetItems: 12,

  /** Claude Code 에게 넘길 후보 수. 여기서 최종 targetItems 를 고릅니다. */
  candidatePoolSize: 60,

  /**
   * 주제별 최소 할당석.
   *
   * 왜 필요한가: 점수식의 인기도 항은 HN·Reddit 처럼 지표가 있는 소스에만
   * 의미가 있습니다. 블로그·뉴스레터는 인기가 낮은 게 아니라 **측정이 안 되는**
   * 것인데 기본값 1.2 를 받아 HN(2.1~2.9)에 구조적으로 밀립니다.
   * 실측: 할당석 없이는 web 수집 35건 중 후보에 3건만 올라왔습니다.
   *
   * 후보 풀의 역할은 "전역 상위 N건"이 아니라 Claude 에게 **균형 잡힌 메뉴**를
   * 주는 것입니다. 최종 선별은 어차피 Claude 가 합니다.
   *
   * 각 주제 안에서는 점수 순으로 채웁니다. 해당 주제 항목이 부족하면
   * 남은 자리는 전역 점수 순으로 넘어갑니다.
   */
  quota: {
    web: 14,
    ai: 12,
    kr: 8,
    tool: 4,
  },

  /** 본문을 실제로 긁어올 상위 후보 수 (네트워크 비용 때문에 제한) */
  enrichTopN: 30,

  boost: [
    { pattern: 'agent|agentic|MCP|model context protocol|tool use', weight: 2.0 },
    { pattern: 'claude|anthropic', weight: 1.8 },
    { pattern: 'LLM|inference|context window|RAG|fine-?tun', weight: 1.5 },
    { pattern: 'developer experience|DX|devtool|productivity', weight: 1.4 },
    { pattern: 'typescript|react|next\\.?js|vite|bun|deno', weight: 1.3 },
    { pattern: 'benchmark|evaluation|eval harness', weight: 1.2 },
    { pattern: 'open ?source|self-?host', weight: 1.15 },
  ],

  mute: [
    { pattern: 'crypto|blockchain|web3|NFT|bitcoin|ethereum', weight: 0.05 },
    { pattern: 'layoff|해고|hiring freeze|IPO|stock price|주가', weight: 0.15 },
    { pattern: 'ask hn: |show hn: who is hiring', weight: 0.1 },
    { pattern: 'dating|politics|election', weight: 0.1 },
  ],

  /**
   * 워치리스트 — 점수와 무관하게 무조건 후보에 통과시킵니다.
   * 릴리스 노트나 스펙 변경처럼 "인기는 없지만 놓치면 안 되는" 것들.
   */
  watchlist: [
    'claude code',
    'model context protocol',
    'TC39',
  ],

  /**
   * 재등장 억제. 최근 N일 안에 다룬 URL 은 다시 안 올립니다.
   * (제목이 유사한 클러스터는 dedupe 단계에서 별도로 묶입니다)
   */
  suppressDays: 7,

  /** 주말엔 양이 적으니 스킵. 토요일 주간 롤업으로 대체 (Phase 3) */
  skipWeekends: false,
};
