import type { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";

export interface MaintenanceOptions {
  usageRetentionDays?: number;
  runEventRetentionDays?: number;
  routingAttemptRetentionDays?: number;
  maxBackupFiles?: number;
}

export interface MaintenanceReport {
  rolledUpUsageRows: number;
  prunedUsageRows: number;
  prunedRunEvents: number;
  prunedRoutingAttempts: number;
  checkpointed: boolean;
  durationMs: number;
}

export function applySqliteProductionPragmas(db: DatabaseSync): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 8000;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;
    PRAGMA temp_store = MEMORY;
    PRAGMA cache_size = -16384;
    PRAGMA wal_autocheckpoint = 1000;
  `);
}

export function ensureProductionIndexesAndRollupTable(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS usage_daily_rollups (
      day TEXT NOT NULL,
      source TEXT NOT NULL,
      site_id TEXT NOT NULL DEFAULT '',
      site_name TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL,
      request_count INTEGER NOT NULL DEFAULT 0,
      ok_count INTEGER NOT NULL DEFAULT 0,
      prompt_tokens INTEGER NOT NULL DEFAULT 0,
      completion_tokens INTEGER NOT NULL DEFAULT 0,
      cost_cny REAL NOT NULL DEFAULT 0,
      official_usd REAL NOT NULL DEFAULT 0,
      PRIMARY KEY (day, source, site_id, model)
    );

    CREATE INDEX IF NOT EXISTS idx_messages_conv_created
      ON messages(conversation_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_usage_logs_created
      ON usage_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_usage_logs_site_model_created
      ON usage_logs(site_id, model, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_run_events_run_seq
      ON run_events(run_id, sequence_no);
    CREATE INDEX IF NOT EXISTS idx_run_events_created
      ON run_events(created_at);
    CREATE INDEX IF NOT EXISTS idx_routing_attempts_run_status
      ON routing_attempts(run_id, status);
    CREATE INDEX IF NOT EXISTS idx_routing_attempts_started
      ON routing_attempts(started_at);
    CREATE INDEX IF NOT EXISTS idx_attachments_conv_msg
      ON message_attachments(conversation_id, message_id);
    CREATE INDEX IF NOT EXISTS idx_attachments_orphan_created
      ON message_attachments(created_at)
      WHERE conversation_id IS NULL;
    CREATE INDEX IF NOT EXISTS idx_approvals_status_created
      ON approvals(status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_agent_runs_conv_updated
      ON agent_runs(conversation_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_agent_runs_status
      ON agent_runs(status);
    CREATE INDEX IF NOT EXISTS idx_memories_project_enabled_prio
      ON project_memories(project_key, enabled, priority DESC, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_site_groups_site
      ON site_groups(site_id);
    CREATE INDEX IF NOT EXISTS idx_api_keys_site_enabled
      ON api_keys(site_id, enabled);
    CREATE INDEX IF NOT EXISTS idx_purchase_lots_site_time
      ON purchase_lots(site_id, purchased_at DESC);
  `);
}

export function createConsistentBackup(
  db: DatabaseSync,
  backupDir: string,
  reason = "auto",
  maxBackupFiles = 10
): string {
  mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const safeReason = reason.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || "auto";
  const targetPath = join(backupDir, `patter-${stamp}-${safeReason}.db`);

  const escaped = targetPath.replace(/'/g, "''");
  db.exec(`VACUUM INTO '${escaped}';`);

  pruneOldBackups(backupDir, maxBackupFiles);
  return targetPath;
}

function pruneOldBackups(backupDir: string, maxKeep: number): void {
  if (!existsSync(backupDir) || maxKeep <= 0) return;
  const files = readdirSync(backupDir)
    .filter((f) => f.startsWith("patter-") && f.endsWith(".db"))
    .map((f) => {
      const full = join(backupDir, f);
      return { full, mtimeMs: statSync(full).mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  for (const stale of files.slice(maxKeep)) {
    try {
      unlinkSync(stale.full);
    } catch {
      // ignore stale cleanup error
    }
  }
}

export function withImmediateTransaction<T>(
  db: DatabaseSync,
  fn: () => T,
  maxRetries = 4
): T {
  let attempt = 0;
  while (true) {
    try {
      db.exec("BEGIN IMMEDIATE;");
      const result = fn();
      db.exec("COMMIT;");
      return result;
    } catch (err) {
      try {
        db.exec("ROLLBACK;");
      } catch {
        // ignore rollback error when not in transaction
      }
      const msg = err instanceof Error ? err.message : String(err);
      const isBusy = /SQLITE_BUSY|SQLITE_LOCKED|database is locked/i.test(msg);
      if (!isBusy || attempt >= maxRetries) {
        throw err;
      }
      attempt += 1;
      const waitMs = Math.min(200, 15 * (1 << attempt));
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, waitMs);
    }
  }
}

export function runSqliteMaintenance(
  db: DatabaseSync,
  options: MaintenanceOptions = {}
): MaintenanceReport {
  const startedAt = Date.now();
  const usageDays = options.usageRetentionDays ?? 90;
  const eventDays = options.runEventRetentionDays ?? 30;
  const attemptDays = options.routingAttemptRetentionDays ?? 60;

  const usageCutoff = new Date(Date.now() - usageDays * 86_400_000).toISOString();
  const eventCutoff = new Date(Date.now() - eventDays * 86_400_000).toISOString();
  const attemptCutoff = new Date(Date.now() - attemptDays * 86_400_000).toISOString();

  const stats = withImmediateTransaction(db, () => {
    const rollupRes = db
      .prepare(
        `INSERT INTO usage_daily_rollups (
           day, source, site_id, site_name, model,
           request_count, ok_count, prompt_tokens, completion_tokens, cost_cny, official_usd
         )
         SELECT
           substr(created_at, 1, 10) AS day,
           source,
           COALESCE(site_id, '') AS site_id,
           COALESCE(MAX(site_name), '') AS site_name,
           model,
           COUNT(*) AS request_count,
           SUM(CASE WHEN ok = 1 THEN 1 ELSE 0 END) AS ok_count,
           SUM(prompt_tokens) AS prompt_tokens,
           SUM(completion_tokens) AS completion_tokens,
           SUM(cost_cny) AS cost_cny,
           SUM(official_usd) AS official_usd
         FROM usage_logs
         WHERE created_at < ?
         GROUP BY day, source, COALESCE(site_id, ''), model
         ON CONFLICT(day, source, site_id, model) DO UPDATE SET
           request_count = request_count + excluded.request_count,
           ok_count = ok_count + excluded.ok_count,
           prompt_tokens = prompt_tokens + excluded.prompt_tokens,
           completion_tokens = completion_tokens + excluded.completion_tokens,
           cost_cny = cost_cny + excluded.cost_cny,
           official_usd = official_usd + excluded.official_usd`
      )
      .run(usageCutoff);

    const prunedUsage = db.prepare(`DELETE FROM usage_logs WHERE created_at < ?`).run(usageCutoff);
    const prunedEvents = db
      .prepare(
        `DELETE FROM run_events
         WHERE created_at < ?
           AND run_id IN (
             SELECT id FROM agent_runs
             WHERE status IN ('succeeded', 'failed', 'cancelled')
           )`
      )
      .run(eventCutoff);
    const prunedAttempts = db
      .prepare(`DELETE FROM routing_attempts WHERE started_at < ? AND status != 'running'`)
      .run(attemptCutoff);

    return {
      rolledUpUsageRows: Number(rollupRes.changes ?? 0),
      prunedUsageRows: Number(prunedUsage.changes ?? 0),
      prunedRunEvents: Number(prunedEvents.changes ?? 0),
      prunedRoutingAttempts: Number(prunedAttempts.changes ?? 0),
    };
  });

  let checkpointed = false;
  try {
    db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
    db.exec("PRAGMA optimize;");
    checkpointed = true;
  } catch {
    checkpointed = false;
  }

  return {
    ...stats,
    checkpointed,
    durationMs: Date.now() - startedAt,
  };
}

export function prepareSqliteShutdown(db: DatabaseSync): void {
  try {
    db.exec("PRAGMA optimize;");
    db.exec("PRAGMA wal_checkpoint(PASSIVE);");
  } catch {
    // ignore shutdown pragma error
  }
}
