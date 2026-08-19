import { DatabaseSync } from 'node:sqlite';
import { P, ensureDir } from './paths.js';
import path from 'node:path';

let db;

/**
 * 스키마 버전. 테이블 구조를 바꾸면 올리세요.
 * CREATE TABLE IF NOT EXISTS 는 기존 테이블을 고쳐주지 않기 때문에,
 * 버전이 어긋나면 "no such column" 같은 알기 힘든 오류로 나타납니다.
 * 그걸 명시적인 안내로 바꾸는 것이 이 가드의 목적입니다.
 */
const SCHEMA_VERSION = 2;

export function getDb() {
  if (db) return db;
  ensureDir(path.dirname(P.db));
  db = new DatabaseSync(P.db);

  const current = db.prepare('PRAGMA user_version').get().user_version;
  if (current !== 0 && current !== SCHEMA_VERSION) {
    throw new Error(
      `상태 DB 스키마 버전이 다릅니다 (파일 v${current} ≠ 코드 v${SCHEMA_VERSION}).\n` +
        `  var/state.db 를 옮기고 다시 실행하면 재생성됩니다:\n` +
        `    mv var/state.db var/state.db.bak-v${current}\n` +
        `  실행 이력은 사라지지만 data/<job>/*.json 아카이브는 그대로이므로\n` +
        `  중복 억제 상태는 아카이브에서 다시 시딩할 수 있습니다.`,
    );
  }

  db.exec(`
    -- 실행 이력. 모든 관측(status, dead-man's switch, catchup)의 근거.
    CREATE TABLE IF NOT EXISTS runs (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      job         TEXT NOT NULL,
      date        TEXT NOT NULL,        -- 논리적 실행일 (KST)
      status      TEXT NOT NULL,        -- running | ok | failed | skipped
      stage       TEXT,                 -- 실패 시 어느 단계였는지
      error       TEXT,
      items       INTEGER,
      started_at  TEXT NOT NULL,
      ended_at    TEXT,
      duration_ms INTEGER,
      trigger     TEXT                  -- scheduled | manual | catchup
    );
    CREATE INDEX IF NOT EXISTS idx_runs_job  ON runs(job, started_at DESC);
    CREATE INDEX IF NOT EXISTS idx_runs_date ON runs(job, date);

    -- 잡별 임의 키-값. 잡이 자기 상태를 저장하는 용도.
    CREATE TABLE IF NOT EXISTS kv (
      job   TEXT NOT NULL,
      key   TEXT NOT NULL,
      value TEXT,
      PRIMARY KEY (job, key)
    );

    -- 중복 억제용. "이미 본 것" 을 잡별로 기록.
    CREATE TABLE IF NOT EXISTS seen (
      job        TEXT NOT NULL,
      id         TEXT NOT NULL,
      url        TEXT,
      title      TEXT,
      first_seen TEXT NOT NULL,
      last_seen  TEXT NOT NULL,
      times      INTEGER NOT NULL DEFAULT 1,
      published  INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (job, id)
    );

    -- 발송 멱등성. 같은 날 두 번 돌려도 Slack 은 한 번만.
    CREATE TABLE IF NOT EXISTS delivered (
      job       TEXT NOT NULL,
      date      TEXT NOT NULL,
      workspace TEXT NOT NULL,
      channel   TEXT NOT NULL,
      ts        TEXT,
      sent_at   TEXT NOT NULL,
      PRIMARY KEY (job, date, workspace, channel)
    );

    -- dead-man's switch 가 같은 경고를 반복하지 않도록
    CREATE TABLE IF NOT EXISTS alerts (
      key       TEXT PRIMARY KEY,
      last_sent TEXT NOT NULL
    );
  `);
  db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  return db;
}

// ── 실행 이력 ──────────────────────────────────────────────────────────
export function startRun(job, date, trigger) {
  const r = getDb()
    .prepare(
      `INSERT INTO runs (job, date, status, started_at, trigger) VALUES (?, ?, 'running', ?, ?)`,
    )
    .run(job, date, new Date().toISOString(), trigger);
  return Number(r.lastInsertRowid);
}

export function finishRun(id, { status, stage, error, items }) {
  const row = getDb().prepare(`SELECT started_at FROM runs WHERE id = ?`).get(id);
  const started = row ? new Date(row.started_at).getTime() : Date.now();
  getDb()
    .prepare(
      `UPDATE runs SET status = ?, stage = ?, error = ?, items = ?, ended_at = ?, duration_ms = ? WHERE id = ?`,
    )
    .run(status, stage ?? null, error ? String(error).slice(0, 2000) : null, items ?? null,
         new Date().toISOString(), Date.now() - started, id);
}

export function lastRun(job, { okOnly = false } = {}) {
  return getDb()
    .prepare(
      `SELECT * FROM runs WHERE job = ? ${okOnly ? "AND status = 'ok'" : ''} ORDER BY started_at DESC LIMIT 1`,
    )
    .get(job);
}

export function runHistory(job, limit = 10) {
  return getDb()
    .prepare(`SELECT * FROM runs WHERE job = ? ORDER BY started_at DESC LIMIT ?`)
    .all(job, limit);
}

/** 이 논리적 실행일에 이미 성공한 적 있는지 — catchup 중복 방지 */
export function succeededOn(job, date) {
  return !!getDb()
    .prepare(`SELECT 1 FROM runs WHERE job = ? AND date = ? AND status = 'ok' LIMIT 1`)
    .get(job, date);
}

/** 프로세스가 죽어 'running' 으로 남은 유령 실행 정리 */
export function reapStaleRuns(maxAgeMs = 6 * 60 * 60 * 1000) {
  const cutoff = new Date(Date.now() - maxAgeMs).toISOString();
  return getDb()
    .prepare(
      `UPDATE runs SET status = 'failed', error = '프로세스가 응답 없이 종료됨 (stale)', ended_at = ?
       WHERE status = 'running' AND started_at < ?`,
    )
    .run(new Date().toISOString(), cutoff).changes;
}

// ── 잡별 네임스페이스 핸들 ──────────────────────────────────────────────
/** 잡에 주입되는 상태 API. 다른 잡의 데이터를 건드릴 수 없습니다. */
export function stateFor(job) {
  const d = () => getDb();
  return {
    get(key, fallback = null) {
      const row = d().prepare(`SELECT value FROM kv WHERE job = ? AND key = ?`).get(job, key);
      return row ? JSON.parse(row.value) : fallback;
    },
    set(key, value) {
      d()
        .prepare(`INSERT INTO kv (job, key, value) VALUES (?, ?, ?)
                  ON CONFLICT(job, key) DO UPDATE SET value = excluded.value`)
        .run(job, key, JSON.stringify(value));
    },

    /** 대량 기록. 이미 본 것은 times 를 올립니다. */
    markSeen(items) {
      const now = new Date().toISOString();
      const stmt = d().prepare(
        `INSERT INTO seen (job, id, url, title, first_seen, last_seen) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(job, id) DO UPDATE SET last_seen = excluded.last_seen, times = times + 1`,
      );
      for (const it of items) stmt.run(job, it.id, it.url ?? null, it.title ?? null, now, now);
    },

    /** 발행된 것만 억제 대상. 후보로만 올랐던 건 다시 기회를 줍니다. */
    isSuppressed(id, days) {
      const row = d()
        .prepare(`SELECT last_seen, published FROM seen WHERE job = ? AND id = ?`)
        .get(job, id);
      if (!row || !row.published) return false;
      return (Date.now() - new Date(row.last_seen).getTime()) / 864e5 < days;
    },

    markPublished(ids) {
      const stmt = d().prepare(`UPDATE seen SET published = 1 WHERE job = ? AND id = ?`);
      for (const id of ids) stmt.run(job, id);
    },

    wasDelivered(date, workspace, channel) {
      return !!d()
        .prepare(`SELECT 1 FROM delivered WHERE job = ? AND date = ? AND workspace = ? AND channel = ?`)
        .get(job, date, workspace, channel);
    },

    /** 재발송을 위해 발송 기록을 지웁니다 (auto notify --force) */
    clearDelivery(date, workspace, channel) {
      d().prepare(`DELETE FROM delivered WHERE job = ? AND date = ? AND workspace = ? AND channel = ?`)
        .run(job, date, workspace, channel);
    },

    recordDelivery(date, workspace, channel, ts) {
      d()
        .prepare(`INSERT OR REPLACE INTO delivered (job, date, workspace, channel, ts, sent_at)
                  VALUES (?, ?, ?, ?, ?, ?)`)
        .run(job, date, workspace, channel, ts ?? null, new Date().toISOString());
    },
  };
}

/** 같은 경고를 하루에 한 번만 */
export function shouldAlert(key, cooldownMs = 20 * 60 * 60 * 1000) {
  const row = getDb().prepare(`SELECT last_sent FROM alerts WHERE key = ?`).get(key);
  if (row && Date.now() - new Date(row.last_sent).getTime() < cooldownMs) return false;
  getDb()
    .prepare(`INSERT OR REPLACE INTO alerts (key, last_sent) VALUES (?, ?)`)
    .run(key, new Date().toISOString());
  return true;
}
