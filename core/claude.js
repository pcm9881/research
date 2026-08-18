import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { P, ensureDir } from './paths.js';
import { withSlot } from './lock.js';
import { validate } from './validate.js';
import { parseDuration } from './schedule.js';

/**
 * Claude Code 헤드리스 호출 — 이 플랫폼의 핵심 재사용 자산.
 *
 * API 키를 쓰지 않고 `claude -p` 로 구독 인증을 그대로 사용합니다.
 * 프롬프트는 인라인으로 박지 않고 `.claude/skills/<skill>/SKILL.md` 에 둡니다.
 * 그러면 대화형으로 `/<skill>` 을 쳐서 자동 실행과 완전히 같은 경로로
 * 디버깅·튜닝할 수 있습니다.
 *
 * 계약:
 *   입력  var/work/<job>/<date>/<skill>.in.json
 *   출력  var/work/<job>/<date>/<skill>.out.json   ← 스킬이 여기에 씁니다
 */

/** 전역 동시 실행 상한. 잡이 늘어도 rate limit 에 걸리지 않게. */
const MAX_CONCURRENT = Number(process.env.CLAUDE_MAX_CONCURRENT ?? 1);

export function makeClaude({ job, date, workDir, log, dryRun }) {
  return async function claude(skill, payload, opts = {}) {
    const { schema, timeout = '12m', retries = 1, allowedTools = 'Read,Write,Glob,Grep,WebFetch' } = opts;

    ensureDir(workDir);
    const inFile = path.join(workDir, `${skill}.in.json`);
    const outFile = path.join(workDir, `${skill}.out.json`);
    fs.writeFileSync(inFile, JSON.stringify(payload, null, 2));

    if (dryRun && process.env.CLAUDE_DRY_STUB === '1') {
      log.warn(`[dry-run] Claude Code 호출을 건너뜁니다 (${skill})`);
      return null;
    }

    const timeoutMs = parseDuration(timeout);
    let lastErrors = null;

    for (let attempt = 0; attempt <= retries; attempt++) {
      fs.rmSync(outFile, { force: true });

      const hint =
        attempt === 0
          ? ''
          : ` 이전 시도가 스키마 검증에 실패했습니다. 반드시 고칠 것: ${lastErrors.slice(0, 6).join(' / ')}`;

      // 슬롯 안에서만 실제 호출 — 잡 간 직렬화 지점
      try {
        await withSlot('claude', MAX_CONCURRENT, () =>
          invoke({
            args: [
              '-p', `/${skill} ${job} ${date}${hint}`,
              '--allowedTools', allowedTools,
              '--permission-mode', 'acceptEdits',
              '--max-turns', '60',
              '--output-format', 'json',
            ],
            logFile: path.join(workDir, `${skill}.claude.log`),
            timeoutMs,
            log,
          }),
        { log });
      } catch (err) {
        // 타임아웃은 재시도하지 않습니다 — 한 번 더 돌리면 남은 예산을 확실히
        // 넘기고, 발송 시각까지 못 맞춥니다. 그 외(프로세스 크래시 등)는
        // 일시적일 수 있으므로 남은 횟수만큼 다시 시도합니다.
        const isTimeout = /타임아웃/.test(err.message);
        if (isTimeout || attempt === retries) throw err;
        lastErrors = [err.message];
        log.warn(`Claude Code 호출 실패, 재시도합니다 (${attempt + 1}/${retries + 1}): ${err.message}`);
        continue;
      }

      if (!fs.existsSync(outFile)) {
        lastErrors = [`${skill}.out.json 이 생성되지 않았습니다`];
        log.warn(`Claude Code 가 출력 파일을 만들지 않았습니다 (시도 ${attempt + 1}/${retries + 1})`);
        continue;
      }

      let parsed;
      try {
        parsed = JSON.parse(fs.readFileSync(outFile, 'utf8'));
      } catch (err) {
        lastErrors = [`JSON 파싱 실패: ${err.message}`];
        log.warn(`출력이 유효한 JSON 이 아닙니다 (시도 ${attempt + 1}/${retries + 1})`);
        continue;
      }

      if (!schema) return parsed;

      const { ok, errors } = validate(parsed, schema);
      if (ok) return parsed;

      lastErrors = errors;
      log.warn(
        `스키마 검증 실패 ${errors.length}건 (시도 ${attempt + 1}/${retries + 1}):\n  - ` +
          errors.slice(0, 8).join('\n  - '),
      );
    }

    throw new Error(
      `Claude Code 출력이 스키마를 만족하지 않습니다 (${retries + 1}회 시도). ` +
        `마지막 오류: ${(lastErrors ?? []).slice(0, 3).join(' / ')}. ` +
        `로그: ${path.relative(P.root, path.join(workDir, `${skill}.claude.log`))}`,
    );
  };
}

function invoke({ args, logFile, timeoutMs, log }) {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const child = spawn('claude', args, {
      cwd: P.root, // 스킬이 상대경로로 파일을 읽으므로 루트 고정
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const out = [];
    const err = [];
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));

    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      // SIGTERM 을 무시하면 강제 종료
      setTimeout(() => child.kill('SIGKILL'), 5000);
      reject(new Error(`Claude Code 타임아웃 (${Math.round(timeoutMs / 1000)}s)`));
    }, timeoutMs);

    child.on('error', (e) => {
      clearTimeout(timer);
      reject(
        new Error(
          e.code === 'ENOENT'
            ? `claude 를 찾을 수 없습니다. PATH 에 있는지 확인하세요 (auto doctor)`
            : `claude 실행 실패: ${e.message}`,
        ),
      );
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      ensureDir(path.dirname(logFile));
      fs.writeFileSync(
        logFile,
        Buffer.concat(out).toString() + '\n--- stderr ---\n' + Buffer.concat(err).toString(),
      );
      log.info(`Claude Code 완료 (${Math.round((Date.now() - t0) / 1000)}s, exit ${code})`);
      if (code !== 0) return reject(new Error(`claude 종료 코드 ${code}`));
      resolve();
    });
  });
}
