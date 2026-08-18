/**
 * Claude Code 출력 계약.
 *
 * core/claude.js 가 이 스키마로 검증하고, 실패하면 오류 목록을 프롬프트에
 * 붙여 1회 재시도합니다. 통과한 뒤 reconcile() 이 입력값과 대조합니다.
 */
export const DIGEST_SCHEMA = {
  type: 'object',
  required: ['headline', 'items'],
  properties: {
    date: { type: 'string' },
    prompt_version: { type: 'string' },
    headline: { type: 'string', minLength: 5 },
    curation_note: { type: 'string' },
    items: {
      type: 'array',
      minItems: 1,
      maxItems: 30,
      items: {
        type: 'object',
        required: ['id', 'title_ko', 'tldr', 'why_it_matters'],
        properties: {
          id: { type: 'string', minLength: 4 },
          title_ko: { type: 'string', minLength: 2 },
          title_original: { type: 'string' },
          tldr: { type: 'string', minLength: 10 },
          why_it_matters: { type: 'string', minLength: 20 },
          points: { type: 'array', items: { type: 'string' } },
          topics: { type: 'array', items: { type: 'string' } },
          depth: { type: 'string', enum: ['skim', 'read', 'deep'] },
          reading_minutes: { type: 'number', nullable: true },
          quote: {
            type: 'object',
            nullable: true,
            properties: { original: { type: 'string' }, ko: { type: 'string' } },
          },
        },
      },
    },
    also_noted: {
      type: 'array',
      items: {
        type: 'object',
        required: ['title_ko', 'url'],
        properties: { title_ko: { type: 'string' }, url: { type: 'string' }, source: { type: 'string' } },
      },
    },
  },
};

/**
 * LLM 출력을 후보 목록과 대조해 사실관계를 복원합니다.
 *
 * 스키마 검증은 "형식이 맞는가"만 봅니다. 여기서는 "내용이 진짜인가"를 봅니다:
 * 후보에 없는 id 는 환각이므로 버리고, url·출처·발행시각은 수집 당시 값으로
 * 되돌립니다. LLM 이 링크를 그럴듯하게 바꿔 쓰는 사고가 실제로 발생합니다.
 */
export function reconcile(raw, candidates, log) {
  const byId = new Map(candidates.map((c) => [c.id, c]));
  const items = [];
  const dropped = [];

  for (const [i, item] of (raw.items ?? []).entries()) {
    const src = byId.get(item.id);
    if (!src) {
      dropped.push(`items[${i}] 후보에 없는 id: ${item.id}`);
      continue;
    }
    items.push({
      ...item,
      // 아래 필드는 항상 수집 당시 값을 신뢰합니다
      url: src.url,
      source: src.source_label,
      source_id: src.source,
      author: src.author,
      published_at: src.published_at,
      discussion_url: src.discussion_url ?? null,
      signals: src.signals,
      title_original: item.title_original || src.title,
      topics: item.topics?.length ? item.topics : src.topics,
      points: Array.isArray(item.points) ? item.points.slice(0, 4) : [],
      depth: ['skim', 'read', 'deep'].includes(item.depth) ? item.depth : 'read',
      reading_minutes: Number.isFinite(item.reading_minutes) ? item.reading_minutes : null,
    });
  }

  if (dropped.length) log?.warn(`대조 단계에서 ${dropped.length}건 제외:\n  - ${dropped.join('\n  - ')}`);

  return {
    headline: raw.headline ?? '',
    curation_note: raw.curation_note ?? '',
    prompt_version: raw.prompt_version ?? null,
    items,
    also_noted: (raw.also_noted ?? [])
      .filter((a) => a?.url && a?.title_ko)
      .map((a) => ({ title_ko: a.title_ko, url: a.url, source: a.source ?? '' })),
  };
}
