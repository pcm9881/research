import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const DB_PATH = path.resolve('data/state.db');

let db;

export function getDb() {
  if (db) return db;
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  db = new DatabaseSync(DB_PATH);
  db.exec(`
    CREATE TABLE IF NOT EXISTS seen (
      id          TEXT PRIMARY KEY,
      url         TEXT NOT NULL,
      title       TEXT,
      source      TEXT,
      first_seen  TEXT NOT NULL,
      last_seen   TEXT NOT NULL,
      times_seen  INTEGER NOT NULL DEFAULT 1,
      published   INTEGER NOT NULL DEFAULT 0   -- 다이제스트에 실제로 실렸는지
    );
    CREATE INDEX IF NOT EXISTS idx_seen_last ON seen(last_seen);

    -- 멱등성: 같은 날 두 번 돌려도 Slack 에 두 번 안 가게
    CREATE TABLE IF NOT EXISTS delivered (
      date       TEXT NOT NULL,
      workspace  TEXT NOT NULL,
      channel    TEXT NOT NULL,
      ts         TEXT,
      sent_at    TEXT NOT NULL,
      PRIMARY KEY (date, workspace, channel)
    );

    CREATE TABLE IF NOT EXISTS runs (
      date      TEXT PRIMARY KEY,
      status    TEXT NOT NULL,
      items     INTEGER,
      finished_at TEXT
    );
  `);
  return db;
}

/** 최근 N일 안에 이미 다룬 URL 인지 */
export function isSuppressed(id, days) {
  const row = getDb()
    .prepare(`SELECT last_seen, published FROM seen WHERE id = ?`)
    .get(id);
  if (!row || !row.published) return false;
  const ageDays = (Date.now() - new Date(row.last_seen).getTime()) / 864e5;
  return ageDays < days;
}

export function recordSeen(items) {
  const now = new Date().toISOString();
  const stmt = getDb().prepare(`
    INSERT INTO seen (id, url, title, source, first_seen, last_seen, times_seen)
    VALUES (?, ?, ?, ?, ?, ?, 1)
    ON CONFLICT(id) DO UPDATE SET last_seen = excluded.last_seen, times_seen = times_seen + 1
  `);
  for (const it of items) stmt.run(it.id, it.url, it.title, it.source, now, now);
}

export function markPublished(ids) {
  const stmt = getDb().prepare(`UPDATE seen SET published = 1 WHERE id = ?`);
  for (const id of ids) stmt.run(id);
}

export function wasDelivered(date, workspace, channel) {
  return !!getDb()
    .prepare(`SELECT 1 FROM delivered WHERE date = ? AND workspace = ? AND channel = ?`)
    .get(date, workspace, channel);
}

export function recordDelivery(date, workspace, channel, ts) {
  getDb()
    .prepare(
      `INSERT OR REPLACE INTO delivered (date, workspace, channel, ts, sent_at) VALUES (?, ?, ?, ?, ?)`,
    )
    .run(date, workspace, channel, ts ?? null, new Date().toISOString());
}

export function recordRun(date, status, items) {
  getDb()
    .prepare(`INSERT OR REPLACE INTO runs (date, status, items, finished_at) VALUES (?, ?, ?, ?)`)
    .run(date, status, items ?? null, new Date().toISOString());
}

/** launchd 가 놓친 실행을 깨어날 때 복구하기 위한 조회 */
export function lastSuccessfulRun() {
  const row = getDb()
    .prepare(`SELECT date FROM runs WHERE status = 'ok' ORDER BY date DESC LIMIT 1`)
    .get();
  return row?.date ?? null;
}
