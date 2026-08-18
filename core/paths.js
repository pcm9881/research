import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

/** 플랫폼 루트. cwd 에 의존하지 않습니다 — launchd 에서 호출될 때 중요합니다. */
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const P = {
  root: ROOT,
  core: path.join(ROOT, 'core'),
  jobs: path.join(ROOT, 'jobs'),
  skills: path.join(ROOT, '.claude', 'skills'),

  /** 커밋되는 아카이브 — 잡 결과의 원본. 렌더링을 다시 돌릴 수 있는 근거. */
  archive: (job) => path.join(ROOT, 'data', job),

  /** 발행 루트. GitHub Pages 는 브랜치 소스로 `/` 와 `/docs` 만 지원하므로 고정입니다. */
  site: path.join(ROOT, 'docs'),
  siteJob: (pubPath) => path.join(ROOT, 'docs', pubPath),

  /** 런타임 상태 — gitignore 대상, 전부 재생성 가능 */
  var: path.join(ROOT, 'var'),
  db: path.join(ROOT, 'var', 'state.db'),
  work: (job, date) => path.join(ROOT, 'var', 'work', job, date),
  runs: (job, date) => path.join(ROOT, 'var', 'runs', job, date),
  cache: (job) => path.join(ROOT, 'var', 'cache', job),
  lock: (job) => path.join(ROOT, 'var', 'locks', `${job}.lock`),
};

export const ensureDir = (d) => {
  fs.mkdirSync(d, { recursive: true });
  return d;
};
