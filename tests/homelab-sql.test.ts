import { Database } from 'bun:sqlite'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'bun:test'
import { LATEST_TS_PER_NODE_SQL } from '../shared/homelab/sql'

// Runs the shared D1 queries on real SQLite with every migration applied, so
// results and query plans follow production's schema and indexes. D1 bills
// rows read, so a plan that scans `metrics` reads the whole table every call.

const MIGRATIONS = join(import.meta.dir, '..', 'migrations')
const WEEK_START = 1_796_900_000

function migratedDb() {
  const db = new Database(':memory:')
  for (const file of readdirSync(MIGRATIONS).filter((name) => name.endsWith('.sql')).sort()) {
    db.exec(readFileSync(join(MIGRATIONS, file), 'utf8'))
  }
  return db
}

/** A week of heartbeats: nas and pi5 every 3 min, ha-yellow every 2 min. pi5 went quiet an hour before the end. */
function seededDb() {
  const db = migratedDb()
  const insert = db.prepare('INSERT INTO metrics (ts, node_id) VALUES (?1, ?2)')
  const end = WEEK_START + 7 * 86400
  db.transaction(() => {
    for (let ts = WEEK_START; ts < end; ts += 180) insert.run(ts, 'nas')
    for (let ts = WEEK_START + 7; ts < end - 3600; ts += 180) insert.run(ts, 'pi5')
    for (let ts = WEEK_START + 11; ts < end; ts += 120) insert.run(ts, 'ha-yellow')
  })()
  return db
}

function queryPlan(db: Database, sql: string) {
  return (db.query(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[]).map((row) => row.detail)
}

/** Plan steps that walk a whole table or index instead of seeking into it. */
function fullScans(plan: string[]) {
  return plan.filter((step) => /^SCAN (metrics|service_status|s)\b/.test(step))
}

describe('LATEST_TS_PER_NODE_SQL', () => {
  test('returns each node newest heartbeat, the same rows as GROUP BY', () => {
    const db = seededDb()
    const expected = db.query('SELECT node_id, MAX(ts) AS last_ts FROM metrics GROUP BY node_id ORDER BY node_id').all()
    expect(expected).toHaveLength(3)
    expect(db.query(LATEST_TS_PER_NODE_SQL).all()).toEqual(expected)
  })

  test('returns no rows when no node has reported', () => {
    expect(migratedDb().query(LATEST_TS_PER_NODE_SQL).all()).toEqual([])
  })

  test('seeks idx_metrics_node_ts instead of scanning metrics', () => {
    const db = seededDb()
    const plan = queryPlan(db, LATEST_TS_PER_NODE_SQL)
    expect(fullScans(plan)).toEqual([])
    expect(plan.some((step) => step.startsWith('SEARCH metrics USING COVERING INDEX idx_metrics_node_ts'))).toBe(true)
    // The GROUP BY this replaced walks the whole index, which fullScans catches.
    expect(fullScans(queryPlan(db, 'SELECT node_id, MAX(ts) AS last_ts FROM metrics GROUP BY node_id'))).not.toEqual([])
  })
})
