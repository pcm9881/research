import { lastRun } from './state.js';
import { nextFire, lastFireBetween } from './schedule.js';
import { alert } from './slack.js';

/**
 * Dead-man's switch.
 *
 * 잡이 "실패해서" 알리는 게 아니라 **실행 자체가 안 된 것**을 잡아냅니다.
 * 조용히 아무 일도 일어나지 않는 게 개인 자동화를 죽이는 1번 원인입니다.
 * 실패 알림은 잡이 돌기라도 해야 나가는데, 맥이 꺼져 있었으면 그마저 없습니다.
 *
 * 판정: 마지막 성공 이후 cron 이 발화했어야 하는 횟수가 2회를 넘으면 정체.
 */
export async function checkHealth({ jobs, log, now = new Date() }) {
  const stale = [];

  for (const entry of jobs) {
    const { meta, name } = entry;
    if (!meta.enabled) continue;

    const ok = lastRun(name, { okOnly: true });
    const any = lastRun(name);

    // 한 번도 안 돌아본 잡은 아직 판정하지 않습니다 (설치 직후 오탐 방지)
    if (!ok) {
      if (any) log.info(`  ${name}: 아직 성공 이력 없음 (마지막 시도 ${any.status})`);
      continue;
    }

    const since = new Date(ok.started_at);
    const missedFires = countFires(meta.cron, since, now, meta.timezone);

    if (missedFires >= 2) {
      const hours = Math.round((+now - +since) / 3600000);
      stale.push({ name, hours, missedFires, lastStatus: any?.status, lastAt: any?.started_at });
    }
  }

  if (!stale.length) return { stale: 0 };

  log.warn(`정체된 잡 ${stale.length}건: ${stale.map((s) => s.name).join(', ')}`);

  await alert({
    title: `🕳️ 자동화가 멈춰 있습니다 (${stale.length}건)`,
    lines: [
      ...stale.map(
        (s) =>
          `• *${s.name}* — 마지막 성공 ${s.hours}시간 전, 예정 실행 ${s.missedFires}회 누락` +
          (s.lastStatus && s.lastStatus !== 'ok' ? ` (마지막 시도: ${s.lastStatus})` : ''),
      ),
      '',
      '`auto status` 로 확인하고 `auto doctor` 로 환경을 점검하세요.',
    ],
    key: `stale:${stale.map((s) => s.name).sort().join(',')}`,
    log,
  }).catch((err) => log.error(`정체 알림 실패: ${err.message}`));

  return { stale: stale.length, jobs: stale };
}

/** since ~ now 사이 cron 발화 횟수 (최대 50까지만 셈) */
function countFires(cron, since, now, timeZone) {
  let count = 0;
  let cursor = now;
  for (let i = 0; i < 50; i++) {
    const fire = lastFireBetween(cron, since, cursor, timeZone);
    if (!fire) break;
    count++;
    cursor = new Date(+fire - 60000);
    if (+cursor <= +since) break;
  }
  return count;
}

/** status 표시용 요약 */
export function summarize(entry, now = new Date()) {
  const { meta, name } = entry;
  const ok = lastRun(name, { okOnly: true });
  const any = lastRun(name);
  const next = meta.enabled ? nextFire(meta.cron, now, meta.timezone) : null;

  let health = 'unknown';
  if (!meta.enabled) health = 'disabled';
  else if (!ok) health = any ? 'never-succeeded' : 'never-run';
  else if (countFires(meta.cron, new Date(ok.started_at), now, meta.timezone) >= 2) health = 'stale';
  else if (any && any.status === 'failed' && (!ok || any.started_at > ok.started_at)) health = 'failing';
  else health = 'ok';

  return {
    name,
    schedule: meta.schedule,
    enabled: meta.enabled,
    health,
    lastStatus: any?.status ?? null,
    lastAt: any?.started_at ?? null,
    lastOkAt: ok?.started_at ?? null,
    lastDurationMs: any?.duration_ms ?? null,
    lastItems: ok?.items ?? null,
    lastError: any?.status === 'failed' ? any.error : null,
    nextAt: next?.toISOString() ?? null,
  };
}
