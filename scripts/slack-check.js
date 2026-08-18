#!/usr/bin/env node
/**
 * Slack 설정 진단.
 *
 *   npm run slack:check          토큰·워크스페이스·채널·스코프 확인 (전송 안 함)
 *   npm run slack:check -- --send  실제로 테스트 메시지 1건 전송
 *
 * Slack API 오류는 `missing_scope`, `channel_not_found` 처럼 짧게만 나와서
 * 원인을 짐작하기 어렵습니다. 이 스크립트가 어디를 고쳐야 하는지까지 알려줍니다.
 */
import { loadDotenv } from '../src/lib/env.js';
import { slack } from '../config/slack.js';

loadDotenv();

const SEND = process.argv.includes('--send');
const API = 'https://slack.com/api';

// Phase 1 발송에 반드시 필요한 스코프
const REQUIRED_SCOPES = ['chat:write'];
// 있으면 좋은 것들 (없어도 발송은 됩니다)
const OPTIONAL_SCOPES = {
  'chat:write.public': '봇을 초대하지 않아도 public 채널에 전송 가능',
  'channels:read': '이 진단 스크립트의 채널 확인 기능',
  'reactions:read': 'Phase 4 이모지 피드백 루프',
  'channels:history': 'Phase 4 이모지 피드백 루프',
};

const c = {
  ok: (s) => `\x1b[32m${s}\x1b[0m`,
  warn: (s) => `\x1b[33m${s}\x1b[0m`,
  err: (s) => `\x1b[31m${s}\x1b[0m`,
  dim: (s) => `\x1b[90m${s}\x1b[0m`,
  b: (s) => `\x1b[1m${s}\x1b[0m`,
};

async function call(token, method, params = {}) {
  const res = await fetch(`${API}/${method}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json; charset=utf-8',
    },
    body: JSON.stringify(params),
  });
  return res.json();
}

/** 채널 이름 → ID. 페이지네이션 처리. */
async function findChannel(token, name) {
  const target = name.replace(/^#/, '');
  let cursor;
  for (let page = 0; page < 10; page++) {
    const res = await call(token, 'conversations.list', {
      types: 'public_channel,private_channel',
      exclude_archived: true,
      limit: 200,
      ...(cursor ? { cursor } : {}),
    });
    if (!res.ok) return { error: res.error };
    const hit = (res.channels ?? []).find((ch) => ch.name === target);
    if (hit) return { channel: hit };
    cursor = res.response_metadata?.next_cursor;
    if (!cursor) break;
  }
  return { error: 'channel_not_found' };
}

let problems = 0;
let checked = 0;

console.log(c.b('\nSlack 설정 진단\n'));

for (const ws of slack.workspaces) {
  const token = process.env[ws.tokenEnv];

  console.log(c.b(`━━ ${ws.label} (${ws.id})`));
  console.log(c.dim(`   config/slack.js: enabled=${ws.enabled}, tokenEnv=${ws.tokenEnv}`));

  // .env.example 을 그대로 복사한 상태 (xoxb-... 같은 자리표시자)
  const isPlaceholder = token && (token.includes('...') || token === 'xoxb-');

  if (!ws.enabled) {
    console.log(c.dim(`   건너뜀 — enabled:false (쓰려면 config/slack.js 에서 true 로)`));
    console.log();
    continue;
  }
  if (!token || isPlaceholder) {
    console.log(
      `   ${c.warn('토큰 미입력')} — .env 의 ${c.b(ws.tokenEnv)} 를 아직 채우지 않았습니다`,
    );
    console.log(c.dim('   → 아래 "앱 만들기" 순서대로 진행한 뒤 xoxb- 토큰을 붙여넣으세요.'));
    problems++;
    console.log();
    continue;
  }
  if (!token.startsWith('xoxb-')) {
    console.log(
      `   ${c.err('토큰 형식 오류')} — ${c.b('xoxb-')} 로 시작해야 합니다 (현재: ${token.slice(0, 6)}…)\n` +
        c.dim('   → OAuth & Permissions 페이지의 "Bot User OAuth Token" 을 복사하세요.\n') +
        c.dim('     "User OAuth Token"(xoxp-) 이나 App-Level Token(xapp-) 이 아닙니다.'),
    );
    problems++;
    console.log();
    continue;
  }

  // ── 1. 토큰이 살아있는지 + 어느 워크스페이스인지 ────────────────────
  const auth = await call(token, 'auth.test');
  if (!auth.ok) {
    console.log(`   ${c.err('토큰 인증 실패')} — ${auth.error}`);
    if (auth.error === 'invalid_auth' || auth.error === 'token_revoked') {
      console.log(c.dim('   → 앱을 재설치하고 토큰을 다시 발급받으세요.'));
    }
    problems++;
    console.log();
    continue;
  }
  console.log(`   ${c.ok('✓')} 워크스페이스: ${c.b(auth.team)}  /  봇: ${c.b('@' + auth.user)}`);

  // ── 2. 스코프 확인 ────────────────────────────────────────────────
  // auth.test 응답 헤더가 아니라 apps.permissions 로는 못 봅니다.
  // 실제 부여된 스코프는 auth.test 의 응답 헤더 x-oauth-scopes 에 있습니다.
  const scopeRes = await fetch(`${API}/auth.test`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}` },
  });
  const granted = (scopeRes.headers.get('x-oauth-scopes') ?? '').split(',').map((s) => s.trim());

  const missingRequired = REQUIRED_SCOPES.filter((s) => !granted.includes(s));
  if (missingRequired.length) {
    console.log(`   ${c.err('필수 스코프 누락')}: ${missingRequired.join(', ')}`);
    console.log(c.dim('   → OAuth & Permissions → Bot Token Scopes 에 추가 후 Reinstall'));
    problems++;
  } else {
    console.log(`   ${c.ok('✓')} 필수 스코프 확보 (chat:write)`);
  }
  const missingOptional = Object.keys(OPTIONAL_SCOPES).filter((s) => !granted.includes(s));
  if (missingOptional.length) {
    console.log(`   ${c.warn('선택 스코프 없음')}:`);
    for (const s of missingOptional) console.log(c.dim(`     - ${s.padEnd(20)} ${OPTIONAL_SCOPES[s]}`));
  }

  // ── 3. 채널별 확인 ────────────────────────────────────────────────
  for (const target of ws.targets) {
    checked++;
    const label = `   ${target.channel}`;

    if (!granted.includes('channels:read')) {
      console.log(`${label}  ${c.dim('채널 확인 생략 (channels:read 없음)')}`);
      continue;
    }

    const { channel, error } = await findChannel(token, target.channel);
    if (error === 'channel_not_found') {
      console.log(`${label}  ${c.err('채널을 찾을 수 없습니다')}`);
      console.log(c.dim(`     → Slack 에서 ${target.channel} 채널을 먼저 만드세요.`));
      console.log(c.dim(`       private 채널이면 groups:read 스코프도 필요합니다.`));
      problems++;
      continue;
    }
    if (error) {
      console.log(`${label}  ${c.err(error)}`);
      problems++;
      continue;
    }

    const priv = channel.is_private;
    const canPostWithoutJoin = !priv && granted.includes('chat:write.public');
    let state;
    if (channel.is_member) {
      state = c.ok('✓ 봇이 채널에 있음');
    } else if (canPostWithoutJoin) {
      state = c.ok('✓ 미참여지만 chat:write.public 으로 전송 가능');
    } else {
      state = c.err('✗ 봇이 채널에 없습니다');
      problems++;
    }
    console.log(`${label}  ${state}  ${c.dim(`(${channel.id}${priv ? ', private' : ''})`)}`);
    if (!channel.is_member && !canPostWithoutJoin) {
      console.log(c.dim(`     → 해당 채널에서 실행: /invite @${auth.user}`));
    }
    console.log(c.dim(`     주제 필터: ${JSON.stringify(target.topics)}`));

    // ── 4. 실제 전송 테스트 ────────────────────────────────────────
    if (SEND) {
      const post = await call(token, 'chat.postMessage', {
        channel: channel.id,
        text: '테스트 메시지 — Daily Research 설정이 정상입니다.',
        blocks: [
          {
            type: 'section',
            text: {
              type: 'mrkdwn',
              text:
                ':white_check_mark: *Daily Research 연결 테스트*\n' +
                `이 메시지가 보이면 \`${ws.id}\` → \`${target.channel}\` 경로가 정상입니다.\n` +
                `주제 필터: \`${JSON.stringify(target.topics)}\``,
            },
          },
        ],
      });
      if (post.ok) {
        console.log(`     ${c.ok('→ 테스트 메시지 전송됨')}`);
      } else {
        console.log(`     ${c.err('→ 전송 실패: ' + post.error)}`);
        if (post.error === 'not_in_channel') {
          console.log(c.dim(`       /invite @${auth.user} 를 실행하세요.`));
        }
        problems++;
      }
    }
  }
  console.log();
}

// ── 부가 확인 ────────────────────────────────────────────────────────
console.log(c.b('━━ 기타 설정'));
const base = process.env.SITE_BASE_URL;
if (!base || base.includes('<')) {
  console.log(`   ${c.warn('SITE_BASE_URL 미설정')} — Slack "전체 보기" 링크가 동작하지 않습니다`);
} else {
  console.log(`   ${c.ok('✓')} SITE_BASE_URL: ${base}`);
}
const alert = process.env.ALERT_CHANNEL;
if (!alert || alert.includes('your-')) {
  console.log(`   ${c.warn('ALERT_CHANNEL 미설정')} — 파이프라인이 실패해도 알림이 안 옵니다`);
  console.log(c.dim('     → 본인 Slack 멤버 ID(U로 시작) 또는 채널명. 프로필 → 더보기 → 멤버 ID 복사'));
} else {
  console.log(`   ${c.ok('✓')} ALERT_CHANNEL: ${alert}`);
}

console.log();
if (problems === 0) {
  console.log(c.ok(c.b(`문제 없음. 채널 ${checked}개 확인 완료.`)));
  if (!SEND) console.log(c.dim('실제 전송까지 확인하려면: npm run slack:check -- --send'));
} else {
  console.log(c.err(c.b(`문제 ${problems}건. 위 내용을 확인하세요.`)));
  process.exitCode = 1;
}
console.log();
