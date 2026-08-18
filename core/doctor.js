import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { P } from './paths.js';
import { loadJobs } from './registry.js';
import { workspaces } from '../config/workspaces.js';
import { slackCall } from './slack.js';

/**
 * 환경 진단.
 *
 * 이 파일의 존재 이유: 처음 구축할 때 launchd 가 nvm 의 node 를 못 찾고,
 * TCC 가 ~/Documents 를 막아 exit 126 으로 죽었습니다. 둘 다 launchd 로그를
 * 파헤쳐서야 알아냈습니다. 그런 종류의 문제는 실행 전에 여기서 잡아야 합니다.
 */

const c = {
  ok: (s) => `\x1b[32m${s}\x1b[0m`,
  warn: (s) => `\x1b[33m${s}\x1b[0m`,
  err: (s) => `\x1b[31m${s}\x1b[0m`,
  dim: (s) => `\x1b[90m${s}\x1b[0m`,
  b: (s) => `\x1b[1m${s}\x1b[0m`,
};

const LABEL = 'com.276.automation';

export async function doctor({ deep = false } = {}) {
  const results = [];
  const add = (level, name, msg, fix) => results.push({ level, name, msg, fix });

  console.log(c.b('\nauto doctor\n'));

  // ── 1. 설치 위치와 TCC ──────────────────────────────────────────────
  const home = os.homedir();
  const protectedDirs = ['Documents', 'Desktop', 'Downloads'].map((d) => path.join(home, d));
  const inProtected = protectedDirs.find((d) => P.root === d || P.root.startsWith(d + path.sep));
  if (inProtected) {
    add(
      'error',
      '설치 위치',
      `${P.root} 는 macOS 보호 디렉토리(${path.basename(inProtected)}) 안입니다.`,
      `launchd 에서 띄운 프로세스는 여기 파일을 읽지 못해 exit 126 으로 죽습니다.\n` +
        `     ~/automation 처럼 홈 바로 아래로 옮기거나, /bin/bash 에 전체 디스크 접근 권한을 주세요.`,
    );
  } else {
    add('ok', '설치 위치', `${P.root} (TCC 보호 디렉토리 밖)`);
  }

  // 실제 쓰기 가능한지
  try {
    const probe = path.join(P.var, '.doctor-probe');
    fs.mkdirSync(P.var, { recursive: true });
    fs.writeFileSync(probe, 'x');
    fs.rmSync(probe);
    add('ok', 'var/ 쓰기', '가능');
  } catch (err) {
    add('error', 'var/ 쓰기', err.message, 'var/ 디렉토리 권한을 확인하세요.');
  }

  // ── 2. 실행 파일 (launchd 의 제한된 PATH 기준) ────────────────────────
  add('ok', 'node', `${process.version} @ ${process.execPath}`);

  const claudePath = which('claude');
  if (claudePath) {
    let ver = '';
    try {
      ver = execFileSync(claudePath, ['--version'], { encoding: 'utf8', timeout: 15000 }).trim();
    } catch {
      /* 버전 조회 실패는 치명적이지 않음 */
    }
    add('ok', 'claude', `${ver || '설치됨'} @ ${claudePath}`);
  } else {
    add('error', 'claude', 'PATH 에서 찾을 수 없습니다', 'Claude Code 를 설치하고 PATH 를 확인하세요.');
  }

  // launchd 는 .zshrc 를 읽지 않습니다. run.sh 가 PATH 를 직접 잡는지 확인.
  const runner = path.join(P.root, 'scripts', 'tick.sh');
  if (fs.existsSync(runner)) {
    const body = fs.readFileSync(runner, 'utf8');
    const covers = ['nvm', 'export PATH'].every((k) => body.includes(k));
    add(
      covers ? 'ok' : 'warn',
      'tick.sh PATH',
      covers ? 'nvm 경로 + PATH 명시 확인' : 'PATH 를 명시하지 않는 것 같습니다',
      covers ? null : 'launchd 는 .zshrc 를 읽지 않아 nvm 의 node 를 못 찾습니다.',
    );
  } else {
    add('warn', 'tick.sh', '없습니다', 'scripts/install.sh 를 실행하세요.');
  }

  // ── 3. launchd 등록 상태 ────────────────────────────────────────────
  const uid = process.getuid?.() ?? 501;
  const printed = spawnSync('launchctl', ['print', `gui/${uid}/${LABEL}`], { encoding: 'utf8' });
  if (printed.status === 0) {
    const out = printed.stdout;
    const exitCode = out.match(/last exit code\s*=\s*(\d+)/)?.[1];
    const runs = out.match(/runs\s*=\s*(\d+)/)?.[1];
    if (exitCode && exitCode !== '0') {
      add(
        'error',
        'launchd',
        `등록됨, 마지막 종료 코드 ${exitCode} (실행 ${runs}회)`,
        exitCode === '126'
          ? 'TCC 차단입니다. 설치 위치를 확인하세요.'
          : `var/launchd.err.log 를 확인하세요.`,
      );
    } else {
      add('ok', 'launchd', `등록됨 (실행 ${runs ?? 0}회, 마지막 종료 코드 ${exitCode ?? 'n/a'})`);
    }
  } else {
    add('warn', 'launchd', '등록되지 않았습니다', './scripts/install.sh 를 실행하세요.');
  }

  // 실행 중 절전 방지. 이게 없으면 잡이 도는 도중 맥이 자면서 Claude Code 가
  // 정지하고, setTimeout 도 멈춰 타임아웃이 몇 배 늦게 발화합니다 (실제로 겪음).
  const caffeinate = which('caffeinate');
  add(
    caffeinate ? 'ok' : 'warn',
    '실행 중 절전 방지',
    caffeinate ? `caffeinate @ ${caffeinate}` : 'caffeinate 를 찾을 수 없습니다',
    caffeinate ? null : '잡 실행 도중 맥이 잠들면 중간에 정지합니다.',
  );

  // 예정 시각에 깨우기 (실행 중 방지와는 다른 문제).
  // 주의: `pmset -g sched` 의 "Scheduled power events" 는 캘린더·분석 등
  // 시스템이 잡아둔 일회성 wake 라서 여기 뭔가 있다고 우리가 커버되는 게
  // 아닙니다. 우리가 원하는 건 `pmset repeat` 이 만드는
  // "Repeating power events" 섹션뿐입니다.
  const pm = spawnSync('pmset', ['-g', 'sched'], { encoding: 'utf8' });
  const repeating = (pm.stdout ?? '').split(/Repeating power events:/i)[1] ?? '';
  const hasRepeat = /wake(orpoweron|poweron)?\s+at/i.test(repeating);
  add(
    hasRepeat ? 'ok' : 'warn',
    '절전 복구',
    hasRepeat
      ? `pmset 반복 예약 있음 (${repeating.trim().split('\n')[0].trim()})`
      : '반복 wake 예약 없음 — 맥이 자면 예정 시각을 건너뜁니다',
    hasRepeat
      ? null
      : 'catchup 이 깨어날 때 복구하므로 치명적이진 않습니다. 정시 실행을 원하면:\n' +
        '     sudo pmset repeat wakeorpoweron MTWRFSU 08:25:00',
  );

  // ── 4. 잡 ──────────────────────────────────────────────────────────
  const { jobs, errors } = await loadJobs();
  for (const e of errors) add('error', `잡: ${e.name}`, e.error, 'jobs/<name>/job.js 를 확인하세요.');
  if (jobs.length) {
    add('ok', '잡 로드', `${jobs.length}개: ${jobs.map((j) => j.name).join(', ')}`);
  } else if (!errors.length) {
    add('warn', '잡 로드', '등록된 잡이 없습니다', 'auto new <name> 으로 만드세요.');
  }

  // 잡이 참조하는 스킬 파일 존재 확인
  for (const j of jobs) {
    if (!j.meta.skill) continue;
    const skillFile = path.join(P.skills, j.meta.skill, 'SKILL.md');
    add(
      fs.existsSync(skillFile) ? 'ok' : 'error',
      `스킬: ${j.meta.skill}`,
      fs.existsSync(skillFile) ? '있음' : `${path.relative(P.root, skillFile)} 이 없습니다`,
      fs.existsSync(skillFile) ? null : 'Claude Code 호출이 실패합니다.',
    );
  }

  // 잡이 가리키는 워크스페이스가 등록돼 있는지
  for (const j of jobs) {
    for (const t of j.meta.notify) {
      const ws = workspaces.find((w) => w.id === t.workspace);
      if (!ws) {
        add('error', `${j.name} → ${t.workspace}`, '등록되지 않은 워크스페이스', 'config/workspaces.js 를 확인하세요.');
      }
    }
  }

  // ── 5. Slack ───────────────────────────────────────────────────────
  for (const ws of workspaces) {
    const token = process.env[ws.tokenEnv];
    if (!ws.enabled) {
      add('skip', `Slack: ${ws.id}`, `비활성 (config/workspaces.js)`);
      continue;
    }
    if (!token || token.includes('...')) {
      add('error', `Slack: ${ws.id}`, `.env 의 ${ws.tokenEnv} 가 비어 있습니다`, 'scripts/slack-app-manifest.yaml 로 앱을 만드세요.');
      continue;
    }
    if (!token.startsWith('xoxb-')) {
      add('error', `Slack: ${ws.id}`, `xoxb- 로 시작해야 합니다 (현재 ${token.slice(0, 6)}…)`, 'Bot User OAuth Token 을 쓰세요 (xoxp- 아님).');
      continue;
    }
    try {
      const auth = await slackCall(token, 'auth.test', {});
      add('ok', `Slack: ${ws.id}`, `${auth.team} / @${auth.user}`);

      if (deep) {
        for (const j of jobs) {
          for (const t of j.meta.notify.filter((t) => t.workspace === ws.id)) {
            try {
              await slackCall(token, 'conversations.list', { limit: 1 });
              add('ok', `채널: ${t.channel}`, `${j.name} → 접근 확인`);
            } catch (err) {
              add('warn', `채널: ${t.channel}`, err.message, '스코프(channels:read) 를 확인하세요.');
            }
          }
        }
      }
    } catch (err) {
      add('error', `Slack: ${ws.id}`, err.message, '앱을 재설치하고 토큰을 다시 발급받으세요.');
    }
    if (!ws.alertChannel) {
      add('warn', `알림: ${ws.id}`, 'alertChannel 이 없습니다', '실패·정체 알림이 안 옵니다. .env 의 ALERT_CHANNEL 을 설정하세요.');
    }
  }

  // ── 6. 발행 ────────────────────────────────────────────────────────
  const base = process.env.SITE_BASE_URL;
  add(
    base && !base.includes('<') ? 'ok' : 'warn',
    'SITE_BASE_URL',
    base && !base.includes('<') ? base : '미설정 — 링크가 상대경로로만 동작합니다',
  );

  // ── 출력 ───────────────────────────────────────────────────────────
  const icon = { ok: c.ok('✓'), warn: c.warn('!'), error: c.err('✗'), skip: c.dim('–') };
  for (const r of results) {
    console.log(`${icon[r.level]} ${c.b(r.name.padEnd(22))} ${r.msg}`);
    if (r.fix) console.log(c.dim(`     → ${r.fix}`));
  }

  const errs = results.filter((r) => r.level === 'error').length;
  const warns = results.filter((r) => r.level === 'warn').length;
  console.log();
  if (errs) console.log(c.err(c.b(`오류 ${errs}건, 경고 ${warns}건 — 오류는 반드시 고쳐야 동작합니다.`)));
  else if (warns) console.log(c.warn(c.b(`오류 없음, 경고 ${warns}건.`)));
  else console.log(c.ok(c.b('전부 정상.')));
  console.log();

  return { errors: errs, warnings: warns, results };
}

/** launchd 가 쓰는 수준의 제한된 PATH 에서 실행 파일 찾기 */
function which(cmd) {
  const dirs = [
    path.join(os.homedir(), '.local', 'bin'),
    '/usr/local/bin',
    '/opt/homebrew/bin',
    '/usr/bin',
    '/bin',
    ...(process.env.PATH ?? '').split(':'),
  ];
  for (const d of dirs) {
    if (!d) continue;
    const f = path.join(d, cmd);
    try {
      fs.accessSync(f, fs.constants.X_OK);
      return f;
    } catch {
      /* 다음 */
    }
  }
  return null;
}
