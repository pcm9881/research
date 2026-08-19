import { tokenFor, liveWorkspaces, getWorkspace } from '../config/workspaces.js';
import { fetchWithRetry, truncate } from './util.js';
import { shouldAlert } from './state.js';

const API = 'https://slack.com/api';

export async function slackCall(token, method, body) {
  const res = await fetchWithRetry(`${API}/${method}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json; charset=utf-8',
    },
    body: JSON.stringify(body),
    retries: 2,
  });
  const data = await res.json();
  if (!data.ok) {
    const extra = data.response_metadata?.messages?.length
      ? ` — ${data.response_metadata.messages.join('; ')}`
      : '';
    throw new Error(`Slack ${method}: ${data.error}${extra}`);
  }
  return data;
}

/** Slack mrkdwn 링크 문법이 깨지지 않도록 */
export const esc = (s = '') =>
  String(s).replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]);

/**
 * 잡 결과를 설정된 대상들에 발송합니다.
 *
 * 잡은 `job.slack(result, target)` 으로 내용만 만들고, 전송·멱등성·오류격리는
 * 플랫폼이 담당합니다.
 */
export async function deliver({ job, meta, date, result, state, log, dryRun }) {
  const targets = meta.notify ?? [];
  if (!targets.length) {
    log.info('notify 대상이 없습니다. 발송 생략.');
    return { sent: [], failed: [] };
  }
  if (typeof job.slack !== 'function') {
    log.warn(`${meta.name} 이 slack() 을 내보내지 않습니다. 발송 생략.`);
    return { sent: [], failed: [] };
  }

  const sent = [];
  const failed = [];
  for (const target of targets) {
    const ws = getWorkspace(target.workspace);
    const token = tokenFor(target.workspace);
    const tag = `${target.workspace}${target.channel}`;

    if (!ws?.enabled) {
      log.info(`  ${tag} — 워크스페이스 비활성, 건너뜀`);
      continue;
    }
    if (!token || token.includes('...')) {
      log.warn(`  ${tag} — 토큰 없음, 건너뜀 (auto doctor 로 확인)`);
      continue;
    }
    // 멱등성 검사는 실제 전송일 때만. dry-run 에서 여기서 빠져나가면
    // 메시지 생성 코드가 한 번도 실행되지 않습니다 — 실제로 이것 때문에
    // slack() 의 크래시를 테스트에서 놓쳐 다이제스트가 하루 미발송됐습니다.
    // dry-run 은 "보내는 것만 빼고 전부" 해야 의미가 있습니다.
    if (!dryRun && state.wasDelivered(date, target.workspace, target.channel)) {
      log.info(`  ${tag} — 이미 발송됨 (멱등성), 건너뜀`);
      continue;
    }

    let payload;
    try {
      payload = await job.slack(result, target);
    } catch (err) {
      log.error(`  ${tag} — 메시지 생성 실패: ${err.message}`);
      failed.push({ ...target, error: `메시지 생성 실패: ${err.message}` });
      continue;
    }
    if (!payload || (!payload.blocks?.length && !payload.text)) {
      log.info(`  ${tag} — 보낼 내용 없음(주제 필터 결과 0건), 건너뜀`);
      continue;
    }

    if (dryRun) {
      log.info(
        `  [dry-run] ${tag} — 블록 ${payload.blocks?.length ?? 0}개` +
          (payload.threadBlocks?.length ? ` + 스레드 ${payload.threadBlocks.length}개` : ''),
      );
      sent.push({ ...target, dryRun: true });
      continue;
    }

    try {
      const parent = await slackCall(token, 'chat.postMessage', {
        channel: target.channel,
        text: payload.text ?? meta.name,
        unfurl_links: false,
        unfurl_media: false,
        blocks: payload.blocks?.slice(0, 50),
      });

      if (payload.threadBlocks?.length) {
        await slackCall(token, 'chat.postMessage', {
          channel: parent.channel,
          thread_ts: parent.ts,
          text: payload.threadText ?? '이어지는 항목',
          unfurl_links: false,
          blocks: payload.threadBlocks.slice(0, 50),
        });
      }

      state.recordDelivery(date, target.workspace, target.channel, parent.ts);
      log.ok(`  ${tag} — 발송 완료`);
      sent.push({ ...target, ts: parent.ts });
    } catch (err) {
      // 채널 하나가 실패해도 나머지는 계속
      log.error(`  ${tag} — 발송 실패: ${err.message}`);
      if (/not_in_channel/.test(err.message)) {
        log.error(`     → 해당 채널에서 봇을 초대하세요 (/invite)`);
      }
      failed.push({ ...target, error: err.message });
    }
  }
  return { sent, failed };
}

/**
 * 운영 알림 (실패 / 정체).
 *
 * 조용히 실패해서 "3일째 안 오네?" 가 되는 게 개인 자동화를 죽이는 1번 원인입니다.
 * 이건 잡이 아니라 플랫폼이 보냅니다.
 */
export async function alert({ title, lines, key, cooldownMs, log }) {
  if (key && !shouldAlert(key, cooldownMs)) {
    log?.info(`알림 억제됨 (쿨다운): ${key}`);
    return false;
  }

  const targets = liveWorkspaces().filter((w) => w.alertChannel);
  if (!targets.length) {
    log?.warn('알림 대상이 없습니다 (.env 의 ALERT_CHANNEL 확인)');
    return false;
  }

  for (const ws of targets) {
    try {
      await slackCall(process.env[ws.tokenEnv], 'chat.postMessage', {
        channel: ws.alertChannel,
        text: title,
        blocks: [
          {
            type: 'section',
            text: { type: 'mrkdwn', text: `*${esc(title)}*\n${lines.map((l) => esc(l)).join('\n')}` },
          },
        ],
      });
      log?.info(`알림 발송: ${ws.id}${ws.alertChannel}`);
    } catch (err) {
      log?.error(`알림 발송 실패 (${ws.id}): ${err.message}`);
    }
  }
  return true;
}

export const failureAlert = ({ job, date, stage, error, log }) =>
  alert({
    title: `🚨 ${job} 실패 (${date})`,
    lines: [
      `단계: \`${stage}\``,
      `오류: \`${truncate(String(error).split('\n')[0], 300)}\``,
      `로그: \`var/runs/${job}/${date}/run.log\``,
      `재실행: \`auto run ${job} --date ${date}\``,
    ],
    key: `fail:${job}:${date}`,
    log,
  });
