import { slack, enabledWorkspaces } from '../../config/slack.js';
import { wasDelivered, recordDelivery } from '../lib/db.js';
import { fetchWithRetry, truncate } from '../lib/util.js';
import { log } from '../lib/log.js';

const API = 'https://slack.com/api';

/**
 * Slack 멀티 워크스페이스 발송.
 *
 * 부모 메시지에 상위 N건, 나머지는 스레드로. 채널이 안 지저분하고
 * 관심 있는 사람만 스레드를 폅니다.
 */
export async function runNotify({ date, digest, dryRun = false }) {
  const workspaces = enabledWorkspaces();
  if (!workspaces.length) {
    log.warn('활성화된 Slack 워크스페이스가 없습니다 (토큰 미설정?). 발송을 건너뜁니다.');
    return [];
  }

  const baseUrl = process.env.SITE_BASE_URL ?? '';
  const dayUrl = `${baseUrl}/${date.slice(0, 4)}/${date.slice(5, 7)}/${date.slice(8, 10)}.html`;
  const sent = [];

  for (const ws of workspaces) {
    const token = process.env[ws.tokenEnv];
    for (const target of ws.targets) {
      const items = filterByTopics(digest.items, target.topics);
      if (!items.length) {
        log.info(`  ${ws.id}${target.channel} — 해당 주제 항목 없음, 건너뜀`);
        continue;
      }
      if (wasDelivered(date, ws.id, target.channel)) {
        log.info(`  ${ws.id}${target.channel} — 이미 발송됨 (멱등성), 건너뜀`);
        continue;
      }

      const head = items.slice(0, slack.headlineCount);
      const tail = items.slice(slack.headlineCount);

      if (dryRun) {
        log.info(`  [dry-run] ${ws.id}${target.channel} — ${items.length}건 (헤드 ${head.length} / 스레드 ${tail.length})`);
        sent.push({ workspace: ws.id, channel: target.channel, count: items.length, dryRun: true });
        continue;
      }

      try {
        const parent = await post(token, {
          channel: target.channel,
          text: `${date} 데일리 리서치 — ${digest.headline}`, // 알림/접근성용 폴백
          unfurl_links: false,
          unfurl_media: false,
          blocks: headBlocks({ date, digest, head, dayUrl, total: items.length }),
        });

        if (tail.length || digest.also_noted?.length) {
          await post(token, {
            channel: parent.channel,
            thread_ts: parent.ts,
            text: '나머지 항목',
            unfurl_links: false,
            blocks: threadBlocks({ tail, alsoNoted: digest.also_noted ?? [] }),
          });
        }

        recordDelivery(date, ws.id, target.channel, parent.ts);
        log.ok(`  ${ws.id}${target.channel} — ${items.length}건 발송`);
        sent.push({ workspace: ws.id, channel: target.channel, count: items.length, ts: parent.ts });
      } catch (err) {
        log.error(`  ${ws.id}${target.channel} 발송 실패: ${err.message}`);
      }
    }
  }
  return sent;
}

function filterByTopics(items, topics) {
  if (!topics || topics.includes('*')) return items;
  return items.filter((it) => (it.topics ?? []).some((t) => topics.includes(t)));
}

const DEPTH_EMOJI = { skim: '·', read: '◆', deep: '★' };

function headBlocks({ date, digest, head, dayUrl, total }) {
  const blocks = [
    {
      type: 'header',
      text: { type: 'plain_text', text: `${date} 데일리 리서치`, emoji: true },
    },
    {
      type: 'section',
      text: { type: 'mrkdwn', text: `*${digest.headline}*` },
    },
    { type: 'divider' },
  ];

  for (const [i, it] of head.entries()) {
    blocks.push({
      type: 'section',
      text: {
        type: 'mrkdwn',
        text:
          `${DEPTH_EMOJI[it.depth] ?? '·'} *<${it.url}|${escapeMrkdwn(it.title_ko)}>*\n` +
          `${escapeMrkdwn(truncate(it.tldr, 180))}\n` +
          `_${it.source}${it.reading_minutes ? ` · ${it.reading_minutes}분` : ''}_`,
      },
    });
    if (i < head.length - 1) blocks.push({ type: 'divider' });
  }

  blocks.push({
    type: 'context',
    elements: [
      {
        type: 'mrkdwn',
        text:
          (total > head.length ? `스레드에 ${total - head.length}건 더 · ` : '') +
          (dayUrl.startsWith('http') ? `<${dayUrl}|전체 보기 →>` : '전체 보기: 로컬 docs/'),
      },
    ],
  });

  return blocks;
}

function threadBlocks({ tail, alsoNoted }) {
  const blocks = [];

  for (const it of tail) {
    blocks.push({
      type: 'section',
      text: {
        type: 'mrkdwn',
        text:
          `${DEPTH_EMOJI[it.depth] ?? '·'} *<${it.url}|${escapeMrkdwn(it.title_ko)}>*\n` +
          `${escapeMrkdwn(truncate(it.tldr, 160))}\n_${it.source}_`,
      },
    });
  }

  if (alsoNoted.length) {
    blocks.push({ type: 'divider' });
    blocks.push({
      type: 'section',
      text: {
        type: 'mrkdwn',
        text:
          '*그 외 기록*\n' +
          alsoNoted
            .slice(0, 8)
            .map((a) => `• <${a.url}|${escapeMrkdwn(a.title_ko)}>`)
            .join('\n'),
      },
    });
  }

  // Slack 블록 상한은 50개
  return blocks.slice(0, 48);
}

/** Slack mrkdwn 링크 문법이 깨지지 않도록 */
const escapeMrkdwn = (s = '') => String(s).replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]);

async function post(token, body) {
  const res = await fetchWithRetry(`${API}/chat.postMessage`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json; charset=utf-8',
    },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!data.ok) throw new Error(`Slack API: ${data.error}${data.response_metadata?.messages ? ` — ${data.response_metadata.messages.join('; ')}` : ''}`);
  return data;
}

/**
 * 실패 알림. 조용히 실패해서 "3일째 안 오네?" 가 되는 게 최악입니다.
 * 파이프라인이 어디서 죽든 이건 반드시 나갑니다.
 */
export async function notifyFailure({ date, stage, error }) {
  const ws = slack.workspaces.find((w) => w.id === 'personal');
  const token = ws && process.env[ws.tokenEnv];
  const channel = process.env.ALERT_CHANNEL;
  if (!token || !channel) {
    log.warn('실패 알림 채널이 설정되지 않았습니다 (ALERT_CHANNEL).');
    return;
  }
  try {
    await post(token, {
      channel,
      text: `:rotating_light: 데일리 리서치 실패 (${date})`,
      blocks: [
        {
          type: 'section',
          text: {
            type: 'mrkdwn',
            text: `:rotating_light: *데일리 리서치 파이프라인 실패*\n*날짜:* ${date}\n*단계:* \`${stage}\`\n*오류:* \`\`\`${truncate(String(error), 800)}\`\`\``,
          },
        },
        {
          type: 'context',
          elements: [{ type: 'mrkdwn', text: `로그: \`runs/${date}/run.log\` · 재실행: \`npm run daily\`` }],
        },
      ],
    });
    log.info('실패 알림 발송됨');
  } catch (err) {
    log.error(`실패 알림조차 실패: ${err.message}`);
  }
}
