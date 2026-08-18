/**
 * Slack 워크스페이스 등록부 — 플랫폼 전역. 잡이 아니라 여기서 관리합니다.
 *
 * 잡은 `meta.notify` 에서 workspace id 와 channel 만 가리킵니다.
 * 워크스페이스를 하나 추가하면 모든 잡이 그걸 쓸 수 있게 됩니다.
 *
 * 앱 하나로 여러 잡을 다 처리하는 게 맞습니다 (채널만 다르게).
 * 앱을 잡별로 만들면 토큰·설치·스코프 관리가 잡 수만큼 늘어납니다.
 *
 * 앱 만들기: scripts/slack-app-manifest.yaml 참고. `auto doctor` 로 검증.
 */
export const workspaces = [
  {
    id: 'personal',
    label: '개인 워크스페이스',
    tokenEnv: 'SLACK_TOKEN_PERSONAL',
    enabled: true,
    /** 실패·정체 알림을 받을 곳. 잡 결과와 섞이는 게 싫으면 본인 멤버 ID(U…) 로. */
    alertChannel: process.env.ALERT_CHANNEL || '#daily-research',
  },
  {
    id: 'company',
    label: '회사 워크스페이스',
    tokenEnv: 'SLACK_TOKEN_COMPANY',
    enabled: false, // 토큰 넣고 켜세요
    alertChannel: null,
  },
];

export const getWorkspace = (id) => workspaces.find((w) => w.id === id);

export const tokenFor = (id) => {
  const ws = getWorkspace(id);
  return ws ? process.env[ws.tokenEnv] : undefined;
};

/** 토큰이 실제로 있고 활성화된 워크스페이스만 */
export const liveWorkspaces = () =>
  workspaces.filter((w) => w.enabled && process.env[w.tokenEnv] && !process.env[w.tokenEnv].includes('...'));
