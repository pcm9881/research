import { interests } from './interests.js';
import { runCollect } from './collect/index.js';
import { runScore } from './score.js';
import { runEnrich } from './enrich.js';
import { renderSite, slackPayload } from './render.js';
import { DIGEST_SCHEMA, reconcile } from './schema.js';

/**
 * 잡 #1 — 매일 아침 리서치 다이제스트.
 *
 * 플랫폼이 담당하는 것: 스케줄링, 락, 타임아웃, 상태기록, 아카이브,
 * Claude Code 호출/검증/직렬화, 발행 파일 배치, Slack 전송/멱등성, 실패알림.
 *
 * 이 파일이 담당하는 것: 무엇을 수집하고 어떻게 고르고 어떻게 보여줄지.
 */
export const meta = {
  description: '매일 아침 AI·웹개발·트렌드 리서치 다이제스트',
  schedule: '30 8 * * *',   // 08:30 KST 시작
  deliverAt: '09:00',       // 결과가 일찍 준비돼도 09:00 에 발송
  // 실측: 후보 60건 큐레이션에 8~9분. 여유를 두되 09:00 발송에는 늦지 않게
  // (08:30 시작 → 최악 08:55 종료). 절전 방지는 core/runner.js 가 담당합니다.
  timeout: '25m',
  catchup: true,            // 맥이 자서 놓쳤으면 깨어날 때 복구
  catchupGrace: '10h',
  skill: 'daily-digest',    // .claude/skills/daily-digest/SKILL.md

  notify: [
    { workspace: 'personal', channel: '#daily-research', topics: ['*'] },
    // 회사 워크스페이스를 켜면 주제별로 나눠 보낼 수 있습니다:
    // { workspace: 'company', channel: '#dev-trends', topics: ['web','trend','tool','infra','kr'] },
    // { workspace: 'company', channel: '#ai-lab',     topics: ['ai'] },
  ],

  publish: { path: 'research' },
};

export async function run(ctx) {
  ctx.stage('1. 수집');
  const { items, failures } = await runCollect(ctx);
  if (!items.length) throw new Error('수집된 항목이 0건입니다. 네트워크를 확인하세요.');
  ctx.state.markSeen(items);

  ctx.stage('2. 중복 제거 & 스코어링');
  const candidates = runScore(ctx, items);
  if (!candidates.length) {
    throw new Error('후보가 0건입니다. interests.mute 가 너무 공격적일 수 있습니다.');
  }

  ctx.stage('3. 본문 추출');
  await runEnrich(ctx, candidates);

  ctx.stage('4. 큐레이션 & 번역 (Claude Code)');
  const raw = await ctx.claude(
    'daily-digest',
    {
      date: ctx.date,
      target_items: interests.targetItems,
      items: candidates.map((c) => ({
        id: c.id,
        source: c.source_label,
        lang: c.lang,
        title: c.title,
        url: c.url,
        author: c.author,
        published_at: c.published_at,
        signals: c.signals,
        topics: c.topics,
        also_from: c.also_from,
        watched: c.watched || undefined,
        discussion_url: c.discussion_url,
        content: (c.content ?? '').slice(0, 6000),
      })),
    },
    { schema: DIGEST_SCHEMA, timeout: '18m', retries: 1 },
  );

  // id/url 은 입력값을 신뢰합니다 — LLM 이 링크를 바꿔 쓰는 사고를 막습니다.
  const digest = reconcile(raw, candidates, ctx.log);
  if (!digest.items.length) throw new Error('유효한 항목이 하나도 없습니다.');

  ctx.state.markPublished(digest.items.map((i) => i.id));
  ctx.log.ok(`큐레이션 완료 — ${digest.items.length}건`);

  return { ...digest, failures };
}

/** 아카이브 전체 → 발행 파일. 플랫폼이 docs/research/ 아래에 씁니다. */
export const render = (archive, helpers) => renderSite(archive, helpers);

/** 결과 → Slack 메시지. 전송·멱등성은 플랫폼이 담당합니다. */
export const slack = (result, target) => slackPayload(result, target);
