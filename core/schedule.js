/**
 * 최소 cron 구현. 5필드(분 시 일 월 요일), Asia/Seoul 기준.
 *
 * 외부 의존성을 넣지 않은 이유: 우리가 쓰는 문법은 `30 8 * * *`,
 * `0 9 * * 1-5`, `*​/15 * * * *` 수준이고 이걸 위해 타임존 라이브러리까지
 * 끌고 올 이유가 없습니다. 지원 문법은 아래 parseField 가 전부입니다.
 */

const TZ = 'Asia/Seoul';

/** 특정 시각을 대상 타임존의 필드로 분해 */
export function tzParts(d = new Date(), timeZone = TZ) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false, weekday: 'short',
  });
  const p = {};
  for (const { type, value } of fmt.formatToParts(d)) p[type] = value;
  const WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    year: +p.year, month: +p.month, day: +p.day,
    hour: +(p.hour === '24' ? '0' : p.hour), minute: +p.minute, second: +p.second,
    weekday: WD[p.weekday],
    date: `${p.year}-${p.month}-${p.day}`,
  };
}

/** 대상 타임존 기준 오늘 날짜 (YYYY-MM-DD) */
export const today = (d = new Date(), timeZone = TZ) => tzParts(d, timeZone).date;

function parseField(field, min, max) {
  if (field === '*') return null; // null = 전부 허용
  const allowed = new Set();
  for (const part of field.split(',')) {
    const [range, stepStr] = part.split('/');
    const step = stepStr ? Number(stepStr) : 1;
    if (!Number.isInteger(step) || step < 1) throw new Error(`잘못된 step: ${part}`);
    let lo, hi;
    if (range === '*') {
      [lo, hi] = [min, max];
    } else if (range.includes('-')) {
      const [a, b] = range.split('-').map(Number);
      [lo, hi] = [a, b];
    } else {
      lo = hi = Number(range);
    }
    if (!Number.isInteger(lo) || !Number.isInteger(hi) || lo < min || hi > max || lo > hi) {
      throw new Error(`범위를 벗어난 cron 필드: ${part} (허용 ${min}-${max})`);
    }
    for (let v = lo; v <= hi; v += step) allowed.add(v);
  }
  return allowed;
}

export function parseCron(expr) {
  const f = String(expr).trim().split(/\s+/);
  if (f.length !== 5) throw new Error(`cron 은 5필드여야 합니다 (분 시 일 월 요일): "${expr}"`);
  return {
    expr,
    minute: parseField(f[0], 0, 59),
    hour: parseField(f[1], 0, 23),
    day: parseField(f[2], 1, 31),
    month: parseField(f[3], 1, 12),
    weekday: parseField(f[4], 0, 6),
  };
}

const hit = (set, v) => set === null || set.has(v);

/** 이 분(minute)이 cron 에 매칭되는지 */
export function matches(cron, at = new Date(), timeZone = TZ) {
  const p = tzParts(at, timeZone);
  return (
    hit(cron.minute, p.minute) &&
    hit(cron.hour, p.hour) &&
    hit(cron.month, p.month) &&
    // cron 관례: 일/요일이 모두 지정되면 OR
    (cron.day === null && cron.weekday === null
      ? true
      : cron.day !== null && cron.weekday !== null
        ? cron.day.has(p.day) || cron.weekday.has(p.weekday)
        : hit(cron.day, p.day) && hit(cron.weekday, p.weekday))
  );
}

/**
 * `since` 이후 `until` 까지 사이에 cron 이 발화했어야 하는 마지막 시각.
 * 없으면 null. 분 단위로 훑습니다 (기본 최대 8일 = 11520회, 수 ms).
 *
 * catchup 의 근거: "마지막 성공 이후 발화 시점이 지나갔는가?"
 */
export function lastFireBetween(cron, since, until = new Date(), timeZone = TZ) {
  const start = Math.max(+since, +until - 8 * 864e5);
  let cursor = new Date(Math.floor(+until / 60000) * 60000);
  while (+cursor > start) {
    if (matches(cron, cursor, timeZone)) return cursor;
    cursor = new Date(+cursor - 60000);
  }
  return null;
}

/** 다음 발화 시각 (표시용). 최대 1년까지 탐색. */
export function nextFire(cron, from = new Date(), timeZone = TZ) {
  let cursor = new Date(Math.floor(+from / 60000) * 60000 + 60000);
  for (let i = 0; i < 366 * 24 * 60; i++) {
    if (matches(cron, cursor, timeZone)) return cursor;
    cursor = new Date(+cursor + 60000);
  }
  return null;
}

/** '15m', '2h', '90s', 3000 → ms */
export function parseDuration(v, fallback = 900000) {
  if (v == null) return fallback;
  if (typeof v === 'number') return v;
  const m = String(v).trim().match(/^(\d+(?:\.\d+)?)\s*(ms|s|m|h)?$/i);
  if (!m) throw new Error(`잘못된 duration: ${v}`);
  const mult = { ms: 1, s: 1000, m: 60000, h: 3600000 }[(m[2] ?? 'm').toLowerCase()];
  return Math.round(Number(m[1]) * mult);
}

/** 'HH:MM' 을 해당 날짜의 KST 시각으로 */
export function timeOnDate(date, hhmm, timeZone = TZ) {
  const [h, m] = String(hhmm).split(':').map(Number);
  // KST 는 DST 가 없어 +09:00 고정. 다른 타임존을 쓸 일이 생기면 여기를 고칩니다.
  if (timeZone !== 'Asia/Seoul') throw new Error(`timeOnDate 는 현재 Asia/Seoul 만 지원합니다`);
  return new Date(`${date}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+09:00`);
}
