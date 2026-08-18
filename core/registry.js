import fs from 'node:fs';
import path from 'node:path';
import { P } from './paths.js';
import { parseCron, parseDuration } from './schedule.js';

/**
 * jobs/ 디렉토리를 스캔해 잡을 로드합니다.
 * 잡 추가 = 디렉토리 하나 추가. 등록 절차가 따로 없습니다.
 */
export async function loadJobs({ only } = {}) {
  const dirs = fs
    .readdirSync(P.jobs, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('_') && !d.name.startsWith('.'))
    .map((d) => d.name)
    .sort();

  const jobs = [];
  const errors = [];

  for (const name of dirs) {
    if (only && name !== only) continue;
    const file = path.join(P.jobs, name, 'job.js');
    if (!fs.existsSync(file)) {
      errors.push({ name, error: 'job.js 가 없습니다' });
      continue;
    }
    try {
      const mod = await import(`file://${file}`);
      const meta = normalizeMeta(mod.meta, name);
      if (typeof mod.run !== 'function') throw new Error('run() 을 내보내지 않았습니다');
      jobs.push({ name: meta.name, dir: path.join(P.jobs, name), meta, mod });
    } catch (err) {
      errors.push({ name, error: err.message });
    }
  }

  if (only && !jobs.length && !errors.length) {
    errors.push({ name: only, error: `jobs/${only} 을 찾을 수 없습니다` });
  }
  return { jobs, errors };
}

function normalizeMeta(meta, dirName) {
  if (!meta) throw new Error('meta 를 내보내지 않았습니다');
  if (meta.name && meta.name !== dirName) {
    throw new Error(`meta.name("${meta.name}") 과 디렉토리명("${dirName}") 이 다릅니다`);
  }
  if (!meta.schedule) throw new Error('meta.schedule (cron) 이 필요합니다');

  let cron;
  try {
    cron = parseCron(meta.schedule);
  } catch (err) {
    throw new Error(`meta.schedule: ${err.message}`);
  }

  for (const t of meta.notify ?? []) {
    if (!t.workspace || !t.channel) {
      throw new Error('meta.notify 항목은 workspace 와 channel 이 필요합니다');
    }
  }

  return {
    name: dirName,
    description: meta.description ?? '',
    schedule: meta.schedule,
    cron,
    timezone: meta.timezone ?? 'Asia/Seoul',
    /** 결과가 준비돼도 이 시각까지 기다렸다 발송 (예: '09:00') */
    deliverAt: meta.deliverAt ?? null,
    timeoutMs: parseDuration(meta.timeout, 15 * 60 * 1000),
    /** 놓친 실행을 이 시간 안이면 뒤늦게라도 수행 */
    catchup: meta.catchup !== false,
    catchupGraceMs: parseDuration(meta.catchupGrace, 12 * 60 * 60 * 1000),
    enabled: meta.enabled !== false,
    notify: meta.notify ?? [],
    publish: meta.publish ?? null,
    skill: meta.skill ?? null,
  };
}
