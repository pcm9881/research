import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { Readability } from '@mozilla/readability';
import { interests } from '../../config/interests.js';
import { fetchWithRetry, stripHtml, truncate, mapLimit } from '../lib/util.js';
import { log } from '../lib/log.js';

const CACHE_DIR = path.resolve('cache/content');

/**
 * 본문 추출.
 *
 * 제목+링크만으로 요약하면 품질이 처참합니다. 반드시 본문을 확보하세요.
 * 실패해도 raw_summary 로 폴백하므로 파이프라인은 계속 갑니다.
 */
export async function runEnrich(candidates) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const targets = candidates.slice(0, interests.enrichTopN);
  let hit = 0;
  let fetched = 0;
  let failed = 0;

  await mapLimit(targets, 6, async (item) => {
    const cacheFile = path.join(CACHE_DIR, `${item.id}.md`);
    if (fs.existsSync(cacheFile)) {
      item.content = fs.readFileSync(cacheFile, 'utf8');
      item.content_source = 'cache';
      hit++;
      return;
    }
    try {
      const text = await extract(item);
      if (text && text.length > 300) {
        fs.writeFileSync(cacheFile, text);
        item.content = text;
        item.content_source = 'extracted';
        fetched++;
      } else {
        throw new Error('본문이 너무 짧음');
      }
    } catch (err) {
      // 페이월/봇차단은 흔합니다. 요약문으로 대체하고 넘어갑니다.
      item.content = item.raw_summary || '';
      item.content_source = 'fallback';
      item.content_error = err.message;
      failed++;
    }
  });

  // 본문 없이 남은 후보는 최소한 요약문이라도 채워둡니다
  for (const item of candidates) {
    if (item.content === undefined) {
      item.content = item.raw_summary || '';
      item.content_source = 'summary-only';
    }
  }

  log.info(`본문 추출: 캐시 ${hit} / 신규 ${fetched} / 실패 ${failed} (상위 ${targets.length}건 대상)`);
  return candidates;
}

async function extract(item) {
  // 1차: Readability
  let dom;
  try {
    const res = await fetchWithRetry(item.url, { timeout: 12000, retries: 1 });
    const html = await res.text();
    dom = new JSDOM(html, { url: item.url });
    const article = new Readability(dom.window.document).parse();
    const text = stripHtml(article?.content ?? '');
    if (text.length > 300) return truncate(text, 12000);
  } catch {
    /* 폴백으로 */
  } finally {
    // 필수: 닫지 않으면 jsdom 이 타이머를 붙들고 있어 프로세스가 종료되지 않습니다.
    dom?.window?.close();
  }

  // 2차: jina.ai reader 프록시 (마크다운 변환, 무료 티어)
  const res = await fetchWithRetry(`https://r.jina.ai/${item.url}`, {
    timeout: 20000,
    retries: 1,
    headers: { accept: 'text/plain' },
  });
  return truncate((await res.text()).trim(), 12000);
}
