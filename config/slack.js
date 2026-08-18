/**
 * Slack 멀티 워크스페이스 라우팅.
 *
 * 워크스페이스마다 별도의 Slack App 을 만들고 Bot Token(xoxb-)을 발급받아
 * .env 에 넣으세요. 필요한 Bot Token Scope:
 *   chat:write, chat:write.public
 *   (Phase 4 피드백 루프용: reactions:read, channels:history)
 *
 * 봇을 채널에 초대해야 합니다: 해당 채널에서 `/invite @봇이름`
 * (chat:write.public 이 있으면 public 채널은 초대 없이도 됩니다)
 *
 * topics: ['*'] 이면 전부, 아니면 해당 태그가 붙은 항목만 그 채널로 갑니다.
 */

export const slack = {
  /** 09:00 정각 발송을 목표로 대기. 이 시각을 넘기면 즉시 발송합니다. */
  deliverAt: '09:00',
  /** 이 시각까지 파이프라인이 안 끝나면 부분 결과라도 발송합니다. */
  hardDeadline: '09:15',

  workspaces: [
    {
      id: 'personal',
      label: '개인 워크스페이스',
      tokenEnv: 'SLACK_TOKEN_PERSONAL',
      enabled: true,
      targets: [
        { channel: '#daily-research', topics: ['*'] },
      ],
    },
    {
      id: 'company',
      label: '회사 워크스페이스',
      tokenEnv: 'SLACK_TOKEN_COMPANY',
      enabled: false, // 토큰 넣고 켜세요
      targets: [
        // 회사 채널엔 논문(paper)은 빼고 실무 위주로.
        // 주의: 어떤 target 의 topics 에도 없는 태그는 이 워크스페이스에서 통째로
        // 사라집니다. 태그를 추가하면 여기 라우팅도 같이 확인하세요.
        { channel: '#dev-trends', topics: ['web', 'trend', 'tool', 'infra', 'kr'] },
        { channel: '#ai-lab', topics: ['ai'] },
      ],
    },
  ],

  /** 부모 메시지에 노출할 항목 수. 나머지는 스레드로 내려갑니다. */
  headlineCount: 5,
};

export const enabledWorkspaces = () =>
  slack.workspaces.filter((w) => w.enabled && process.env[w.tokenEnv]);
