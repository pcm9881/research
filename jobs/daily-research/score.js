import { interests } from './interests.js';
import { titleTokens, jaccard, hoursAgo } from '../../core/util.js';

/**
 * 중복 제거 + 스코어링. 300건 → 후보 60건.
 *
 * 여기서 LLM 을 쓰지 않는 게 핵심입니다. 룰 기반으로 충분히 줄일 수 있고,
 * 그래야 재현 가능하고 빠릅니다. 판단이 필요한 최종 선별만 Claude Code 가 합니다.
 */
export function runScore(ctx, items) {
  // ── 1. URL 중복 제거 (같은 글이 여러 소스에 등장) ────────────────────
  const byId = new Map();
  for (const it of items) {
    const prev = byId.get(it.id);
    if (!prev) {
      byId.set(it.id, { ...it, also_from: [] });
    } else {
      // 여러 소스에 동시 등장 = 중요도 신호. 지표는 큰 쪽을 취합니다.
      prev.also_from.push(it.source_label);
      prev.signals = {
        points: Math.max(prev.signals.points ?? 0, it.signals.points ?? 0),
        comments: Math.max(prev.signals.comments ?? 0, it.signals.comments ?? 0),
      };
      prev.topics = [...new Set([...prev.topics, ...it.topics])];
      prev.discussion_url ??= it.discussion_url;
      if (!prev.raw_summary && it.raw_summary) prev.raw_summary = it.raw_summary;
    }
  }
  let pool = [...byId.values()];
  const afterUrl = pool.length;

  // ── 2. 제목 유사도 클러스터링 (URL 은 다른데 같은 사건) ──────────────
  const clustered = [];
  for (const it of pool) {
    const tokens = titleTokens(it.title);
    const match = clustered.find((c) => jaccard(c._tokens, tokens) >= 0.7);
    if (match) {
      match.also_from.push(it.source_label);
      match.signals.points = Math.max(match.signals.points ?? 0, it.signals.points ?? 0);
      match.topics = [...new Set([...match.topics, ...it.topics])];
    } else {
      clustered.push({ ...it, _tokens: tokens });
    }
  }
  pool = clustered;
  const afterCluster = pool.length;

  // ── 3. 최근 발행분 억제 ─────────────────────────────────────────────
  pool = pool.filter((it) => !ctx.state.isSuppressed(it.id, interests.suppressDays));
  const afterSuppress = pool.length;

  // ── 4. 스코어 ──────────────────────────────────────────────────────
  for (const it of pool) {
    const haystack = `${it.title} ${it.raw_summary}`.toLowerCase();

    const popularity = Math.log10(1 + (it.signals.points ?? 0) + (it.signals.comments ?? 0) * 0.5);
    // 인기 지표가 없는 소스(블로그 RSS)는 0점이 되어버리므로 기본값을 줍니다
    const base = popularity > 0 ? popularity : 1.2;

    let boost = 1;
    for (const rule of interests.boost) {
      if (new RegExp(rule.pattern, 'i').test(haystack)) boost = Math.max(boost, rule.weight);
    }
    let mute = 1;
    for (const rule of interests.mute) {
      if (new RegExp(rule.pattern, 'i').test(haystack)) mute = Math.min(mute, rule.weight);
    }

    // 여러 소스에서 동시 언급 = 강한 신호
    const crossSource = 1 + Math.min(it.also_from.length, 3) * 0.25;

    // 신선도 감쇠: 48시간에 걸쳐 절반으로
    const age = hoursAgo(it.published_at);
    const freshness = age >= 999 ? 0.8 : Math.max(0.3, 2 ** (-age / 48));

    const watched = interests.watchlist.some((w) => haystack.includes(w.toLowerCase()));

    it.score = base * it.source_weight * boost * mute * crossSource * freshness;
    it.watched = watched;
    it.score_breakdown = { base, boost, mute, crossSource, freshness, weight: it.source_weight };
  }

  // ── 5. 후보 선정 ────────────────────────────────────────────────────
  //  (1) 워치리스트 — 점수 무관 무조건 통과
  //  (2) 주제별 최소 할당석 — 각 주제 안에서 점수 순
  //  (3) 남은 자리 — 전역 점수 순
  const size = interests.candidatePoolSize;
  const picked = new Set();
  const take = (it) => picked.add(it.id);

  const watched = pool.filter((it) => it.watched);
  watched.forEach(take);

  const byScore = [...pool].sort((a, b) => b.score - a.score);

  const quotaLog = [];
  for (const [topic, want] of Object.entries(interests.quota ?? {})) {
    if (picked.size >= size) break;
    const room = Math.min(want, size - picked.size);
    let got = 0;
    for (const it of byScore) {
      if (got >= room) break;
      if (picked.has(it.id)) continue;
      if (!(it.topics ?? []).includes(topic)) continue;
      take(it);
      got++;
    }
    quotaLog.push(`${topic} ${got}/${want}`);
  }

  // 할당석을 다 채우지 못했으면 그만큼 전역 상위로 메웁니다
  for (const it of byScore) {
    if (picked.size >= size) break;
    if (!picked.has(it.id)) take(it);
  }

  const candidates = byScore
    .filter((it) => picked.has(it.id))
    .map(({ _tokens, ...rest }) => rest);

  ctx.log.info(
    `중복 제거: ${items.length} → ${afterUrl}(URL) → ${afterCluster}(유사제목) → ` +
      `${afterSuppress}(재등장억제) → 후보 ${candidates.length}건` +
      (watched.length ? ` · 워치리스트 ${watched.length}건` : '') +
      (quotaLog.length ? ` · 할당 ${quotaLog.join(', ')}` : ''),
  );
  return candidates;
}
