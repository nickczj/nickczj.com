import { Database } from 'bun:sqlite'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'bun:test'
import { LATEST_SERVICE_STATUS_SQL, LATEST_TS_PER_NODE_SQL } from '../shared/homelab/sql'

// Runs the shared D1 queries on real SQLite with every migration applied, so
// results and query plans follow production's schema and indexes. D1 bills
// rows read, so a plan that scans `metrics` reads the whole table every call.

const MIGRATIONS = join(import.meta.dir, '..', 'migrations')
const WEEK_START = 1_796_900_000

// The queries these replaced: same rows, but each scans all of `metrics`.
const GROUP_BY_LATEST_TS = 'SELECT node_id, MAX(ts) AS last_ts FROM metrics GROUP BY node_id ORDER BY node_id'
const GROUP_BY_SERVICE_STATUS = `SELECT s.ts, s.node_id, s.service, s.state
  FROM service_status s
  INNER JOIN (SELECT node_id, MAX(ts) AS ts FROM metrics GROUP BY node_id) latest
    ON latest.node_id = s.node_id AND latest.ts = s.ts
  ORDER BY s.node_id ASC, s.service ASC`

const SERVICES: Record<string, string[]> = {
  'ha-yellow': ['tailscale'],
  nas: ['immich_server', 'jellyfin', 'tailscale', 'traefik'],
  pi5: ['shlink', 'tailscale']
}

function migratedDb() {
  const db = new Database(':memory:')
  for (const file of readdirSync(MIGRATIONS).filter((name) => name.endsWith('.sql')).sort()) {
    db.exec(readFileSync(join(MIGRATIONS, file), 'utf8'))
  }
  return db
}

/** A week of pushes: nas and pi5 every 3 min, ha-yellow every 2 min. pi5 went quiet an hour before the end. */
function seededDb() {
  const db = migratedDb()
  const metric = db.prepare('INSERT INTO metrics (ts, node_id) VALUES (?1, ?2)')
  const service = db.prepare('INSERT INTO service_status (ts, node_id, service, state) VALUES (?1, ?2, ?3, ?4)')
  const push = (ts: number, nodeId: string) => {
    metric.run(ts, nodeId)
    for (const name of SERVICES[nodeId]!) service.run(ts, nodeId, name, ts % 7 === 0 ? 'down' : 'up')
  }
  const end = WEEK_START + 7 * 86400
  db.transaction(() => {
    for (let ts = WEEK_START; ts < end; ts += 180) push(ts, 'nas')
    for (let ts = WEEK_START + 7; ts < end - 3600; ts += 180) push(ts, 'pi5')
    for (let ts = WEEK_START + 11; ts < end; ts += 120) push(ts, 'ha-yellow')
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
    const expected = db.query(GROUP_BY_LATEST_TS).all()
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
    expect(fullScans(queryPlan(db, GROUP_BY_LATEST_TS))).not.toEqual([])
  })
})

describe('LATEST_SERVICE_STATUS_SQL', () => {
  test('returns the services from each node newest push, the same rows as the GROUP BY join', () => {
    const db = seededDb()
    const expected = db.query(GROUP_BY_SERVICE_STATUS).all()
    expect(expected).toHaveLength(7)
    expect(db.query(LATEST_SERVICE_STATUS_SQL).all()).toEqual(expected)
  })

  test('returns no rows when no node has reported', () => {
    expect(migratedDb().query(LATEST_SERVICE_STATUS_SQL).all()).toEqual([])
  })

  test('seeks metrics and service_status instead of scanning them', () => {
    const db = seededDb()
    const plan = queryPlan(db, LATEST_SERVICE_STATUS_SQL)
    expect(fullScans(plan)).toEqual([])
    expect(plan.some((step) => step.startsWith('SEARCH s USING'))).toBe(true)
    expect(fullScans(queryPlan(db, GROUP_BY_SERVICE_STATUS))).not.toEqual([])
  })
})
