// D1 queries shared by the Pages status API (server/utils/homelab-status.ts)
// and the homelab-watchdog Worker (workers/homelab-watchdog/src/watchdog.ts).

/**
 * CTE `latest(node_id, last_ts)`: each node's newest `metrics` timestamp.
 *
 * Do not swap it for `SELECT node_id, MAX(ts) FROM metrics GROUP BY node_id`.
 * That returns the same rows, but SQLite reads every row of `metrics` to
 * answer it (about 10k at 7-day retention). D1 bills rows read, and the free
 * plan allows 5M a day. The watchdog ran that query every 2 minutes, about 7M
 * rows a day, so from 2026-11-25 D1 refused queries every night until its
 * 00:00 UTC reset.
 *
 * This walks idx_metrics_node_ts instead: one seek finds each next node_id
 * and one more finds its newest ts. That reads about 12 rows for three nodes.
 * tests/homelab-sql.test.ts checks that the plan never scans `metrics`.
 */
const LATEST_METRIC_PER_NODE = `nodes(node_id) AS (
    SELECT (SELECT MIN(node_id) FROM metrics)
    UNION ALL
    SELECT (SELECT MIN(node_id) FROM metrics WHERE node_id > nodes.node_id)
    FROM nodes
    WHERE nodes.node_id IS NOT NULL
  ),
  latest(node_id, last_ts) AS (
    SELECT node_id, (SELECT MAX(ts) FROM metrics WHERE metrics.node_id = nodes.node_id)
    FROM nodes
    WHERE node_id IS NOT NULL
  )`

/** Each node's newest heartbeat, as rows of `{ node_id, last_ts }` ordered by node. */
export const LATEST_TS_PER_NODE_SQL = `WITH RECURSIVE ${LATEST_METRIC_PER_NODE}
  SELECT node_id, last_ts FROM latest`

/** Service states from each node's newest push, ordered by node, then service. */
export const LATEST_SERVICE_STATUS_SQL = `WITH RECURSIVE ${LATEST_METRIC_PER_NODE}
  SELECT s.ts, s.node_id, s.service, s.state
  FROM latest
  JOIN service_status s ON s.node_id = latest.node_id AND s.ts = latest.last_ts
  ORDER BY s.node_id ASC, s.service ASC`
