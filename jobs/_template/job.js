/**
 * __JOB_NAME__ 잡.
 *
 * 플랫폼이 알아서 해주는 것 (직접 짜지 마세요):
 *   스케줄링 · 중복실행 방지 · 타임아웃 · 상태기록 · 아카이브 저장
 *   Claude Code 호출/스키마검증/직렬화 · 발행 파일배치 · Slack 전송/멱등성
 *   실패 알림 · 정체(dead-man's switch) 감지
 *
 * 이 파일이 정하는 것: 무엇을 하고 어떻게 보여줄지.
 */
export const meta = {
  description: '__JOB_NAME__',

  /** cron 5필드 (분 시 일 월 요일), Asia/Seoul 기준 */
  schedule: '0 9 * * *',

  /** 결과가 일찍 준비돼도 이 시각까지 기다렸다 발송. 불필요하면 null */
  deliverAt: null,

  timeout: '10m',

  /** 맥이 자서 예정 시각을 놓쳤을 때 깨어나면 복구 실행 */
  catchup: true,
  catchupGrace: '10h',

  /** 켜기 전까지 스케줄러가 무시합니다 */
  enabled: false,

  /** Claude Code 스킬 이름 (.claude/skills/<skill>/SKILL.md) */
  skill: '__JOB_NAME__',

  /** 워크스페이스는 config/workspaces.js 에 등록된 id */
  notify: [
    // { workspace: 'personal', channel: '#some-channel', topics: ['*'] },
  ],

  /** 정적 사이트 발행 (docs/<path>/). 필요 없으면 null */
  publish: null, // { path: '__JOB_NAME__' }
};

/**
 * 잡 본체.
 *
 * ctx:
 *   ctx.date            대상 날짜 (YYYY-MM-DD, KST)
 *   ctx.log             info / ok / warn / error
 *   ctx.stage(name)     진행 단계 표시. 실패 시 어느 단계였는지 기록됩니다
 *   ctx.state           get/set, markSeen, isSuppressed, markPublished (잡별 격리)
 *   ctx.claude(skill, payload, { schema })   판단이 필요한 부분만 위임
 *   ctx.http(url, opts) 타임아웃·재시도 붙은 fetch
 *   ctx.cacheDir        이 잡 전용 캐시 디렉토리
 *   ctx.dryRun          true 면 Slack 전송이 생략됩니다
 *
 * 반환값은 그대로 data/__JOB_NAME__/<date>.json 에 아카이브됩니다.
 */
export async function run(ctx) {
  ctx.stage('수집');
  // const res = await ctx.http('https://example.com/api');

  ctx.stage('판단');
  // const result = await ctx.claude('__JOB_NAME__', { items }, { schema: MY_SCHEMA });

  return { items: [] };
}

/** 발행할 때만 필요. archive 는 최신순 배열. */
// export function render(archive, helpers) {
//   return { files: { 'index.html': '<h1>…</h1>' }, index: [] };
// }

/** Slack 으로 보낼 때만 필요. null 을 반환하면 발송을 건너뜁니다. */
// export function slack(result, target) {
//   return { text: '요약', blocks: [] , threadBlocks: [] };
// }
