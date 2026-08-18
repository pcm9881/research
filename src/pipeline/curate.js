import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { interests } from '../../config/interests.js';
import { truncate } from '../lib/util.js';
import { log } from '../lib/log.js';

/**
 * 큐레이션 + 요약 + 번역 — Claude Code 헤드리스 호출.
 *
 * API 키를 쓰지 않고 `claude -p` 로 구독 인증을 그대로 사용합니다.
 * 프롬프트는 셸에 인라인으로 박지 않고 .claude/skills/daily-digest/SKILL.md
 * 로 스킬화했습니다. 그래야 대화형으로 `/daily-digest` 를 쳐서 똑같이
 * 디버깅하고 프롬프트를 튜닝할 수 있습니다.
 */
export async function runCurate({ date, workDir, candidates, timeoutMs = 12 * 60 * 1000 }) {
  const candidatesFile = path.join(workDir, 'candidates.json');
  const digestFile = path.join(workDir, 'digest.json');

  // Claude 에게 넘기는 페이로드는 최소화합니다 — 컨텍스트를 요약 품질에 쓰기 위해.
  const payload = {
    date,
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
      content: truncate(c.content ?? '', 6000),
    })),
  };
  fs.writeFileSync(candidatesFile, JSON.stringify(payload, null, 2));
  fs.rmSync(digestFile, { force: true });

  log.info(`Claude Code 호출 — 후보 ${candidates.length}건 → 목표 ${interests.targetItems}건`);

  await invokeClaude({ date, workDir, timeoutMs });

  if (!fs.existsSync(digestFile)) {
    throw new Error(`Claude Code 가 digest.json 을 만들지 않았습니다. ${workDir}/claude.log 를 확인하세요.`);
  }

  const digest = JSON.parse(fs.readFileSync(digestFile, 'utf8'));
  const { valid, errors } = validateDigest(digest, candidates);
  if (errors.length) log.warn(`digest 검증 경고 ${errors.length}건:\n  - ${errors.join('\n  - ')}`);
  if (!valid.items.length) throw new Error('유효한 항목이 하나도 없습니다.');

  log.ok(`큐레이션 완료 — ${valid.items.length}건`);
  return valid;
}

function invokeClaude({ date, workDir, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const args = [
      '-p',
      `/daily-digest ${date}`,
      '--allowedTools',
      'Read,Write,Glob,WebFetch',
      '--permission-mode',
      'acceptEdits',
      '--max-turns',
      '60',
      '--output-format',
      'json',
    ];

    const child = spawn('claude', args, {
      cwd: process.cwd(),
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const chunks = [];
    const errChunks = [];
    child.stdout.on('data', (d) => chunks.push(d));
    child.stderr.on('data', (d) => {
      errChunks.push(d);
      process.stderr.write(d); // 진행 상황을 실시간으로 보기 위해
    });

    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`Claude Code 타임아웃 (${timeoutMs / 1000}s)`));
    }, timeoutMs);

    child.on('error', (err) => {
      clearTimeout(timer);
      reject(new Error(`claude 실행 실패: ${err.message} (PATH 에 claude 가 있는지 확인)`));
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      const out = Buffer.concat(chunks).toString();
      fs.writeFileSync(path.join(workDir, 'claude.log'), out + '\n--- stderr ---\n' + Buffer.concat(errChunks).toString());
      if (code !== 0) return reject(new Error(`claude 종료 코드 ${code}`));
      resolve();
    });
  });
}

/**
 * LLM 출력을 무조건 신뢰하는 파이프라인은 언젠가 반드시 깨집니다.
 * 스키마를 코드로 검증하고, 깨진 항목만 드롭한 뒤 나머지로 진행합니다.
 */
export function validateDigest(digest, candidates) {
  const errors = [];
  const byId = new Map(candidates.map((c) => [c.id, c]));
  const REQUIRED = ['id', 'title_ko', 'url', 'tldr', 'why_it_matters'];

  const items = [];
  for (const [i, item] of (digest.items ?? []).entries()) {
    const missing = REQUIRED.filter((k) => !item[k] || String(item[k]).trim() === '');
    if (missing.length) {
      errors.push(`items[${i}] 필수 필드 누락: ${missing.join(', ')}`);
      continue;
    }
    const src = byId.get(item.id);
    if (!src) {
      errors.push(`items[${i}] 후보에 없는 id: ${item.id} (환각 가능성)`);
      continue;
    }
    // URL 은 항상 원본을 신뢰합니다 — LLM 이 URL 을 바꿔 쓰는 사고를 막습니다.
    items.push({
      ...item,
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

  return {
    valid: {
      date: digest.date,
      headline: digest.headline ?? '',
      curation_note: digest.curation_note ?? '',
      items,
      also_noted: (digest.also_noted ?? [])
        .filter((a) => a?.url && a?.title_ko)
        .map((a) => ({ title_ko: a.title_ko, url: a.url, source: a.source ?? '' })),
    },
    errors,
  };
}
