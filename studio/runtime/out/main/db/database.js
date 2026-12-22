// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/main/db/database.ts
let node_fs = require("node:fs");
let node_path = require("node:path");
let node_crypto = require("node:crypto");
let node_sqlite = require("node:sqlite");
const { DEFAULT_GROUPS, DEFAULT_OFFICIAL_PRICES, DEFAULT_PURCHASE_LOTS, DEFAULT_ROLES, DEFAULT_SITES, DEFAULT_TEAMS, runPatter2Migrations } = require("../../shared/presets.js");
const { Patter2Store } = require("./patter2Store.js");
const { Patter3Store } = require("./patter3Store.js");
const { Patter5Store } = require("./patter5Store.js");
// Stage 1+2 (PR-1): SQLite hardening lives in the isolated stage12 tree and
// only activates behind the sqliteHardening feature flag (default off).
const sqliteHardening = require("../../stage12/main/db/sqliteHardening.js");
const { readRawFlag, isLockedExecutionAllowed } = require("../../stage12/main/featureFlags.js");
// Stage 4 (PR-22A): workstation tables/repository, gated by the
// workstationDb flag (default off), independent of sqliteHardening.
const workstationDbModule = require("../../stage12/main/workstation/workstationDbMigration.js");
var STAGE12_MIGRATION_ID = "stage12-core-v1";
var STAGE4_MIGRATION_ID = "stage4-workstation-v1";
// D:/反重力/antigravity/scratch/patter/src/main/db/database.ts
var PatterDatabase = class {
	db;
	dbPath;
	dataDir;
	v2;
	v3;
	v5;
	migrationResult;
	vault;
	constructor(dataDir, vault, opts = {}) {
		this.dataDir = dataDir;
		this.vault = vault;
		this.closed = false;
		this.stage12 = { configEnabled: false, hardeningEnabled: false, pragmasApplied: false, migrationStatus: "not-run", backupPath: null, error: null };
		this.stage4 = { configEnabled: false, migrationStatus: "not-run", schemaHealthy: false, schemaErrors: [], recoveryStatus: "not-run", recoveredRuns: 0, repositoryReady: false, backupPath: null, error: null };
		(0, node_fs.mkdirSync)(dataDir, { recursive: true });
		this.dbPath = (0, node_path.join)(dataDir, "patter.db");
		const existedBefore = (0, node_fs.existsSync)(this.dbPath) && (0, node_fs.statSync)(this.dbPath).size > 0;
		this.db = new node_sqlite.DatabaseSync(this.dbPath);
		// Flag gates read straight from the raw connection (settings may
		// not exist yet on a fresh DB -> registry default off -> v5 path).
		// Config, pending state and capability readiness are tracked
		// separately per migration (stage4 xhigh P0-01): a backup
		// failure blocks only the migrations pending on that backup and
		// never closes an already-applied independent capability.
		let hardeningFlag = false;
		let workstationFlag = false;
		try {
			hardeningFlag = readRawFlag(this.db, "sqliteHardening", Boolean(opts.isPackaged));
		} catch {
			hardeningFlag = false;
		}
		try {
			workstationFlag = readRawFlag(this.db, "workstationDb", Boolean(opts.isPackaged));
		} catch {
			workstationFlag = false;
		}
		const stage12Ledger = this.migrationLedgerState(STAGE12_MIGRATION_ID);
		const stage4Ledger = this.migrationLedgerState(STAGE4_MIGRATION_ID);
		const stage12AppliedBefore = stage12Ledger.status === "applied";
		const stage4AppliedBefore = stage4Ledger.status === "applied";
		// A ledger read error is never treated as "not migrated":
		// the affected capability stays closed (P0-01).
		if (stage12Ledger.error) {
			hardeningFlag = false;
			this.stage12.migrationStatus = "ledger-error";
			this.stage12.error = stage12Ledger.error;
		}
		if (opts.fleetPreview && !existedBefore) workstationFlag = true;
		if (stage4Ledger.error) {
			workstationFlag = false;
			this.stage4.migrationStatus = "ledger-error";
			this.stage4.error = stage4Ledger.error;
		}
		this.stage12.configEnabled = hardeningFlag;
		this.stage4.configEnabled = workstationFlag;
		const stage12Pending = hardeningFlag && !stage12AppliedBefore;
		const stage4Pending = workstationFlag && !stage4AppliedBefore;
		let backupPath = null;
		let backupFailed = false;
		let backupError = null;
		if (existedBefore && (stage12Pending || stage4Pending)) {
			// One consistent backup BEFORE any schema/seed/migration
			// writes, shared by both pending migrations, in its own
			// boundary (never inside a migration transaction).
			try {
				backupPath = sqliteHardening.createConsistentBackup(this.db, (0, node_path.join)(dataDir, "backups"), stage4Pending && !stage12Pending ? "pre-stage4" : "pre-stage12");
				const probe = new node_sqlite.DatabaseSync(backupPath, { readOnly: true });
				try {
					const row = probe.prepare("PRAGMA integrity_check").get();
					const verdict = row ? String(Object.values(row)[0]) : "";
					if (verdict !== "ok") throw new Error(`backup integrity_check: ${verdict}`);
				} finally {
					probe.close();
				}
			} catch (err) {
				backupFailed = true;
				backupError = err instanceof Error ? err.message : String(err);
				backupPath = null;
			}
		}
		let hardening = hardeningFlag;
		if (backupFailed && stage12Pending) {
			// Skip the pending stage12 migration and its pragmas; an
			// already-applied stage4 capability stays ready.
			hardening = false;
			this.stage12 = { configEnabled: hardeningFlag, hardeningEnabled: false, pragmasApplied: false, migrationStatus: "skipped-backup-failed", backupPath: null, error: backupError };
		}
		if (backupFailed && stage4Pending) {
			this.stage4.migrationStatus = "skipped-backup-failed";
			this.stage4.error = backupError;
		}
		if (hardening) {
			try {
				sqliteHardening.applySqliteProductionPragmas(this.db);
				this.stage12.pragmasApplied = true;
				this.stage12.hardeningEnabled = true;
			} catch (err) {
				// Stage12-only failure: fall back to the v5 pragma pair
				// and skip the stage12 migration; never mask v5
				// schema/data errors. Stage4 may still proceed once
				// foreign_keys is verified on the actual connection.
				this.stage12.migrationStatus = "skipped-pragma-failed";
				this.stage12.error = err instanceof Error ? err.message : String(err);
				hardening = false;
				this.db.exec("PRAGMA journal_mode = WAL;");
				this.db.exec("PRAGMA foreign_keys = ON;");
			}
		} else {
			this.db.exec("PRAGMA journal_mode = WAL;");
			this.db.exec("PRAGMA foreign_keys = ON;");
		}
		this.initSchema();
		try { require("./p621Schema/index.js").applyP621Schemas(this.db); } catch (err) { this.p621SchemaError = err instanceof Error ? err.message : String(err); }
		this.seedDefaultsIfEmpty();
		if (opts.fleetPreview && !existedBefore) {
			for (const name of ["workstationDb", "worktreeIsolation", "nativeAgentRuntime", "unifiedApproval", "agentFleet", "suzhouUi", "protocolCompat", "streamCoalescing", "engineeringTools"]) {
				this.setSetting("feature." + name, "true");
			}
		}
		this.migrationResult = runPatter2Migrations(this.db, this.dataDir, this.dbPath);
		if (hardening) this.runStage12Migration(backupPath, stage12Ledger);
		else if (stage12AppliedBefore && this.stage12.migrationStatus !== "skipped-pragma-failed") {
			this.stage12.migrationStatus = "already-applied";
			this.stage12.backupPath = this.migrationBackupPath(STAGE12_MIGRATION_ID);
		}
		this.stage12.connectionReady = this.stage12.hardeningEnabled &&
			["applied", "already-applied", "not-run"].includes(this.stage12.migrationStatus);
		if (workstationFlag && !(backupFailed && stage4Pending)) {
			this.runStage4Migration(backupPath, stage4Ledger);
		} else if (stage4AppliedBefore && !workstationFlag) {
			// Flag off: tables retained, no recovery writes, no
			// capability. Status only reports the historical state.
			this.stage4.migrationStatus = "already-applied";
			this.stage4.backupPath = this.migrationBackupPath(STAGE4_MIGRATION_ID);
		}
		this.v2 = new Patter2Store(this.db);
		this.v3 = new Patter3Store(this.db, this.vault);
		this.v5 = new Patter5Store(this.db, this.vault);
		// #region p621-schema (D0)
		// #endregion p621-schema
		this.v2.recoverInterruptedRuns();
		this.recoverWorkstationRunsIfReady();
	}
	migrationLedgerState(id) {
		try {
			const table = this.db.prepare(
				"SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'patter_migrations'"
			).get();
			if (!table) return { exists: false, status: null, error: null };
			const row = this.db.prepare("SELECT status FROM patter_migrations WHERE id = ?").get(id);
			return { exists: true, status: row?.status ?? null, error: null };
		} catch (err) {
			return { exists: false, status: null, error: err instanceof Error ? err.message : String(err) };
		}
	}
	migrationApplied(id) {
		return this.migrationLedgerState(id).status === "applied";
	}
	migrationBackupPath(id) {
		try {
			const row = this.db.prepare("SELECT backup_path FROM patter_migrations WHERE id = ?").get(id);
			return row?.backup_path ?? null;
		} catch {
			return null;
		}
	}
	assertLedgerIntegrity() {
		const triggers = this.db.prepare(
			"SELECT name FROM sqlite_master WHERE type = 'trigger' AND lower(tbl_name) = 'patter_migrations'"
		).all();
		if (triggers.length > 0) {
			throw new Error(`migration ledger has unexpected triggers: ${triggers.map((t) => t.name).join(",")}`);
		}
		const table = this.db.prepare(
			"SELECT name, sql FROM sqlite_master WHERE type = 'table' AND lower(name) = 'patter_migrations'"
		).get();
		if (!table) return;
		if (table.name !== "patter_migrations") {
			throw new Error("migration ledger table name is heterogeneous");
		}
		const cols = this.db.prepare("PRAGMA table_xinfo(patter_migrations)").all();
		const expected = ["id", "from_version", "to_version", "status", "backup_path", "error", "started_at", "finished_at"];
		if (cols.length !== expected.length || cols.some((c, i) => c.name !== expected[i])) {
			throw new Error("migration ledger columns are heterogeneous");
		}
		if (Number(cols[0].pk) !== 1) throw new Error("migration ledger primary key is heterogeneous");
		if (cols.some((c) => Number(c.hidden) !== 0)) throw new Error("migration ledger has hidden/generated columns");
		if (cols.filter((c) => Number(c.pk) > 0).length !== 1) throw new Error("migration ledger composite primary key");
		if (/collate/i.test(table.sql ?? "")) throw new Error("migration ledger collation is heterogeneous");
		const fks = this.db.prepare("PRAGMA foreign_key_list(patter_migrations)").all();
		if (fks.length > 0) throw new Error("migration ledger must not have foreign keys");
		const expectedTypes = ["TEXT", "TEXT", "TEXT", "TEXT", "TEXT", "TEXT", "TEXT", "TEXT"];
		if (cols.some((c, i) => String(c.type).toUpperCase() !== expectedTypes[i] || c.dflt_value !== null)) {
			throw new Error("migration ledger column types/defaults are heterogeneous");
		}
		if (Number(cols[3].notnull) !== 1) throw new Error("migration ledger status must be NOT NULL");
		const indexes = this.db.prepare("PRAGMA index_list(patter_migrations)").all();
		for (const idx of indexes) {
			if (Number(idx.unique) === 1 && idx.origin !== "pk") {
				throw new Error("migration ledger has unexpected unique constraint");
			}
		}
		if (this.ledgerHasConflictPolicy(table.sql ?? "")) {
			throw new Error("migration ledger has unexpected conflict policy");
		}
	}
	ledgerHasConflictPolicy(sql) {
		let code = "";
		let i = 0;
		while (i < sql.length) {
			const ch = sql[i];
			const next = sql[i + 1] ?? "";
			if (ch === "/" && next === "*") {
				const end = sql.indexOf("*/", i + 2);
				i = end === -1 ? sql.length : end + 2;
				code += " ";
			} else if (ch === "-" && next === "-") {
				const end = sql.indexOf("\n", i + 2);
				i = end === -1 ? sql.length : end + 1;
				code += " ";
			} else if (ch === '"' || ch === "`" || ch === "[" || ch === "'") {
				const close = ch === "[" ? "]" : ch;
				i += 1;
				while (i < sql.length) {
					if (sql[i] === close) {
						if (sql[i + 1] === close && close !== "]") { i += 2; continue; }
						i += 1;
						break;
					}
					i += 1;
				}
				code += " _quoted_ ";
			} else {
				code += ch;
				i += 1;
			}
		}
		return /\bon\s+conflict\b/i.test(code);
	}
	ensureMigrationLedger() {
		this.db.exec(`CREATE TABLE IF NOT EXISTS patter_migrations (
			id TEXT PRIMARY KEY,
			from_version TEXT,
			to_version TEXT,
			status TEXT NOT NULL,
			backup_path TEXT,
			error TEXT,
			started_at TEXT,
			finished_at TEXT
		);`);
	}
	stage12MigrationApplied() {
		return this.migrationApplied(STAGE12_MIGRATION_ID);
	}
	stage4MigrationApplied() {
		return this.migrationApplied(STAGE4_MIGRATION_ID);
	}
	runStage12Migration(backupPath, ledgerState) {
		const startedAt = new Date().toISOString();
		if (ledgerState?.error) {
			this.stage12.migrationStatus = "ledger-error";
			this.stage12.error = ledgerState.error;
			return;
		}
		const wasApplied12 = ledgerState?.status === "applied";
		try {
			// Ledger table first (additive, transparent to v5.0.0). Its
			// creation is inside the failure boundary: if it fails, the app
			// still starts on the v5 path.
			this.ensureMigrationLedger();
			this.assertLedgerIntegrity();
			const recheck12 = this.migrationLedgerState(STAGE12_MIGRATION_ID);
			if (recheck12.error) throw new Error(`migration ledger re-read failed: ${recheck12.error}`);
			if (wasApplied12 && recheck12.status !== "applied") {
				throw new Error("migration ledger drifted from applied; refusing unbacked re-migration");
			}
			if (recheck12.status === "applied") {
				this.stage12.migrationStatus = "already-applied";
				this.stage12.backupPath = this.migrationBackupPath(STAGE12_MIGRATION_ID);
				return;
			}
			sqliteHardening.withImmediateTransaction(this.db, () => {
				const inTx = this.migrationLedgerState(STAGE12_MIGRATION_ID);
				if (inTx.error) throw new Error(`migration ledger in-transaction read failed: ${inTx.error}`);
				if (inTx.status === "applied") throw new Error("STAGE12_ALREADY_APPLIED");
				if (wasApplied12) throw new Error("migration ledger drifted from applied in transaction");
				sqliteHardening.ensureProductionIndexesAndRollupTable(this.db);
				const ledgerWrite = this.db.prepare(`INSERT INTO patter_migrations (id, from_version, to_version, status, backup_path, error, started_at, finished_at)
					VALUES (?, '5.0.0', 'stage12', 'applied', ?, NULL, ?, ?)
					ON CONFLICT(id) DO UPDATE SET status = 'applied', backup_path = excluded.backup_path, error = NULL, started_at = excluded.started_at, finished_at = excluded.finished_at WHERE patter_migrations.status != 'applied'`).run(STAGE12_MIGRATION_ID, backupPath, startedAt, new Date().toISOString());
				if (Number(ledgerWrite.changes ?? 0) !== 1) throw new Error("migration ledger write did not land");
				const landed = this.migrationLedgerState(STAGE12_MIGRATION_ID);
				if (landed.error || landed.status !== "applied") {
					throw new Error("migration ledger applied state did not land");
				}
			});
			this.stage12.migrationStatus = "applied";
			this.stage12.backupPath = backupPath;
			try { this.setSetting("stage12_migration_error", ""); } catch {}
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			if (message === "STAGE12_ALREADY_APPLIED" || wasApplied12) {
				this.stage12.migrationStatus = wasApplied12 && message !== "STAGE12_ALREADY_APPLIED" ? "unhealthy" : "already-applied";
				this.stage12.backupPath = this.migrationBackupPath(STAGE12_MIGRATION_ID);
				if (message !== "STAGE12_ALREADY_APPLIED") this.stage12.error = message;
				return;
			}
			this.stage12.migrationStatus = "failed";
			this.stage12.backupPath = backupPath;
			this.stage12.error = message;
			// Failure records are independent best-effort writes after
			// rollback; neither may brick startup or skip the other.
			try {
				this.ensureMigrationLedger();
				this.assertLedgerIntegrity();
				this.db.prepare(`INSERT INTO patter_migrations (id, from_version, to_version, status, backup_path, error, started_at, finished_at)
					VALUES (?, '5.0.0', 'stage12', 'failed', ?, ?, ?, ?)
					ON CONFLICT(id) DO UPDATE SET status = 'failed', backup_path = excluded.backup_path, error = excluded.error, started_at = excluded.started_at, finished_at = excluded.finished_at WHERE patter_migrations.status != 'applied'`).run(STAGE12_MIGRATION_ID, backupPath, message.slice(0, 500), startedAt, new Date().toISOString());
			} catch {}
			try { this.setSetting("stage12_migration_error", message.slice(0, 500)); } catch {}
		}
	}

	runStage4Migration(backupPath, ledgerState) {
		const startedAt = new Date().toISOString();
		if (ledgerState?.error) {
			this.stage4.migrationStatus = "ledger-error";
			this.stage4.error = ledgerState.error;
			return;
		}
		const wasApplied = ledgerState?.status === "applied";
		try {
			// Independent of stage12: ledger creation, FK verification
			// and schema health are all inside this failure boundary
			// (stage4 xhigh P0-02/P0-03). Failure never bricks v5
			// startup and never rewrites a historical applied row.
			this.ensureMigrationLedger();
			this.assertLedgerIntegrity();
			const fkRow = this.db.prepare("PRAGMA foreign_keys").get();
			if (!fkRow || Number(Object.values(fkRow)[0]) !== 1) {
				this.db.exec("PRAGMA foreign_keys = ON;");
				const recheck = this.db.prepare("PRAGMA foreign_keys").get();
				if (!recheck || Number(Object.values(recheck)[0]) !== 1) {
					throw new Error("foreign_keys pragma could not be enabled on this connection");
				}
			}
			const recheck4 = this.migrationLedgerState(STAGE4_MIGRATION_ID);
			if (recheck4.error) throw new Error(`migration ledger re-read failed: ${recheck4.error}`);
			if (wasApplied && recheck4.status !== "applied") {
				throw new Error("migration ledger drifted from applied; refusing unbacked re-migration");
			}
			if (recheck4.status === "applied") {
				this.stage4.migrationStatus = "already-applied";
				this.stage4.backupPath = this.migrationBackupPath(STAGE4_MIGRATION_ID);
				const health = workstationDbModule.validateWorkstationSchema(this.db);
				this.stage4.schemaHealthy = health.ok;
				this.stage4.schemaErrors = health.errors;
				if (!health.ok) {
					this.stage4.migrationStatus = "unhealthy";
					this.stage4.error = `workstation schema drift: ${health.errors.join("; ")}`.slice(0, 500);
				}
				return;
			}
			sqliteHardening.withImmediateTransaction(this.db, () => {
				const inTx = this.migrationLedgerState(STAGE4_MIGRATION_ID);
				if (inTx.error) throw new Error(`migration ledger in-transaction read failed: ${inTx.error}`);
				if (inTx.status === "applied") throw new Error("STAGE4_ALREADY_APPLIED");
				if (wasApplied) throw new Error("migration ledger drifted from applied in transaction");
				workstationDbModule.runWorkstationMigrations(this.db);
				const ledgerWrite = this.db.prepare(`INSERT INTO patter_migrations (id, from_version, to_version, status, backup_path, error, started_at, finished_at)
					VALUES (?, '5.0.0', 'stage4', 'applied', ?, NULL, ?, ?)
					ON CONFLICT(id) DO UPDATE SET status = 'applied', backup_path = excluded.backup_path, error = NULL, started_at = excluded.started_at, finished_at = excluded.finished_at WHERE patter_migrations.status != 'applied'`).run(STAGE4_MIGRATION_ID, backupPath, startedAt, new Date().toISOString());
				if (Number(ledgerWrite.changes ?? 0) !== 1) throw new Error("migration ledger write did not land");
				const landed4 = this.migrationLedgerState(STAGE4_MIGRATION_ID);
				if (landed4.error || landed4.status !== "applied") {
					throw new Error("migration ledger applied state did not land");
				}
			});
			this.stage4.migrationStatus = "applied";
			this.stage4.backupPath = backupPath;
			this.stage4.schemaHealthy = true;
			this.stage4.schemaErrors = [];
			try { this.setSetting("stage4_migration_error", ""); } catch {}
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			this.stage4.schemaHealthy = false;
			this.stage4.error = message;
			if (message === "STAGE4_ALREADY_APPLIED") {
				try {
					const health = workstationDbModule.validateWorkstationSchema(this.db);
					this.stage4.schemaHealthy = health.ok;
					this.stage4.migrationStatus = "already-applied";
					this.stage4.backupPath = this.migrationBackupPath(STAGE4_MIGRATION_ID);
					if (!health.ok) this.stage4.error = health.errors.join("; ");
				} catch (healthErr) {
					this.stage4.migrationStatus = "unhealthy";
					this.stage4.error = healthErr instanceof Error ? healthErr.message : String(healthErr);
				}
				return;
			}
			if (wasApplied) {
				// Health-check failure on an applied migration must
				// never overwrite the historical applied ledger row
				// or its backupPath (P0-01).
				this.stage4.migrationStatus = message === "STAGE4_ALREADY_APPLIED" ? "already-applied" : "unhealthy";
				this.stage4.backupPath = this.migrationBackupPath(STAGE4_MIGRATION_ID);
				return;
			}
			this.stage4.migrationStatus = "failed";
			this.stage4.backupPath = backupPath;
			try {
				this.ensureMigrationLedger();
				this.assertLedgerIntegrity();
				this.db.prepare(`INSERT INTO patter_migrations (id, from_version, to_version, status, backup_path, error, started_at, finished_at)
					VALUES (?, '5.0.0', 'stage4', 'failed', ?, ?, ?, ?)
					ON CONFLICT(id) DO UPDATE SET status = 'failed', backup_path = excluded.backup_path, error = excluded.error, started_at = excluded.started_at, finished_at = excluded.finished_at
					WHERE patter_migrations.status != 'applied'`).run(STAGE4_MIGRATION_ID, backupPath, message.slice(0, 500), startedAt, new Date().toISOString());
			} catch {}
			try { this.setSetting("stage4_migration_error", message.slice(0, 500)); } catch {}
		}
	}
	recoverWorkstationRunsIfReady() {
		// P0-15: only with flag on + healthy applied migration.
		// Recovery failure is isolated: ledger untouched, v5 startup
		// continues, but repository/runtime do not report ready.
		if (!this.stage4.configEnabled) return;
		if (!["applied", "already-applied"].includes(this.stage4.migrationStatus) || !this.stage4.schemaHealthy) return;
		try {
			const repo = new workstationDbModule.WorkstationRepository(this.db);
			this.stage4.recoveredRuns = repo.recoverInterruptedWorkflowRuns(new Date().toISOString());
			this.stage4.recoveryStatus = "done";
			this.stage4.recoveryOwnership = "single-instance-lock";
			this.stage4.repositoryReady = true;
		} catch (err) {
			this.stage4.recoveryStatus = "failed";
			this.stage4.repositoryReady = false;
			this.stage4.error = err instanceof Error ? err.message : String(err);
		}
	}
	getStage4Status() {
		return { ...this.stage4, schemaErrors: [...this.stage4.schemaErrors] };
	}
	getWorkstationRepository() {
		if (!this.stage4.repositoryReady) return null;
		return new workstationDbModule.WorkstationRepository(this.db);
	}
	getStage12Status() {
		return { ...this.stage12 };
	}
	runDbMaintenanceIfDue(flags) {
		// Destructive rollup/prune: locked off on real databases (flag
		// registry enforces it); only isolated feature-test runs reach here.
		if (!flags?.isEnabled("dbMaintenance")) return { ran: false, reason: "disabled" };
		if (!isLockedExecutionAllowed(flags, this.dataDir)) return { ran: false, reason: "locked-not-isolated" };
		if (!this.stage12MigrationApplied()) return { ran: false, reason: "migration-not-applied" };
		const last = this.getSetting("db_maintenance_last_run", "");
		if (last && Date.now() - Date.parse(last) < 24 * 3600_000) return { ran: false, reason: "not-due" };
		const report = sqliteHardening.runSqliteMaintenance(this.db);
		this.setSetting("db_maintenance_last_run", new Date().toISOString());
		return { ran: true, report };
	}
	getSchemaVersion() {
		return Number(this.getSetting("schema_version", String(5))) || 5;
	}
	getRawDb() {
		return this.db;
	}
	getVault() {
		return this.vault;
	}
	safeAlter(sql) {
		try {
			this.db.exec(sql);
		} catch {}
	}
	initSchema() {
		this.db.exec(`
      CREATE TABLE IF NOT EXISTS sites (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        base_url TEXT NOT NULL,
        panel_kind TEXT NOT NULL,
        openai_base TEXT NOT NULL,
        anthropic_base TEXT NOT NULL,
        user_concurrency INTEGER NOT NULL DEFAULT 10,
        discount_windows_json TEXT NOT NULL DEFAULT '[]',
        pricing_mode TEXT NOT NULL DEFAULT 'latest',
        has_input_audit INTEGER NOT NULL DEFAULT 0,
        notes TEXT NOT NULL DEFAULT '',
        balance_usd REAL,
        balance_updated_at TEXT,
        session_enc TEXT,
        last_probe_ok INTEGER,
        last_probe_latency_ms INTEGER,
        last_probe_message TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS purchase_lots (
        id TEXT PRIMARY KEY,
        site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
        paid_cny REAL NOT NULL,
        received_usd REAL NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        purchased_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS site_groups (
        id TEXT PRIMARY KEY,
        site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
        group_name TEXT NOT NULL,
        vendor TEXT NOT NULL,
        multiplier REAL NOT NULL,
        billing_mode TEXT NOT NULL DEFAULT 'token',
        per_image_usd REAL,
        quality_tags_json TEXT NOT NULL DEFAULT '[]',
        models_json TEXT NOT NULL DEFAULT '[]',
        notes TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS official_prices (
        model TEXT PRIMARY KEY,
        vendor TEXT NOT NULL,
        input_usd_per_1m REAL NOT NULL,
        output_usd_per_1m REAL NOT NULL,
        cache_read_usd_per_1m REAL NOT NULL DEFAULT 0,
        context_window TEXT NOT NULL DEFAULT ''
      );

      CREATE TABLE IF NOT EXISTS api_keys (
        id TEXT PRIMARY KEY,
        site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
        group_id TEXT REFERENCES site_groups(id) ON DELETE SET NULL,
        label TEXT NOT NULL,
        key_enc TEXT NOT NULL,
        key_tail TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        last_tested_at TEXT,
        last_test_ok INTEGER,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS agent_roles (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        avatar TEXT NOT NULL,
        color TEXT NOT NULL,
        worker_kind TEXT NOT NULL,
        preferred_model TEXT NOT NULL,
        scenario TEXT NOT NULL,
        min_quality_tags_json TEXT NOT NULL DEFAULT '[]',
        budget_cny_per_task REAL NOT NULL DEFAULT 0.5,
        system_prompt TEXT NOT NULL DEFAULT '',
        tools_json TEXT NOT NULL DEFAULT '[]',
        pinned INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS teams (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        mode TEXT NOT NULL,
        member_role_ids_json TEXT NOT NULL DEFAULT '[]',
        total_budget_cny REAL NOT NULL DEFAULT 2.0
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        project_name TEXT NOT NULL DEFAULT '默认工作区',
        workspace_path TEXT,
        mode TEXT NOT NULL DEFAULT 'direct',
        worker_kind TEXT NOT NULL DEFAULT 'antigravity',
        site_id TEXT,
        key_id TEXT,
        model TEXT NOT NULL DEFAULT 'gpt-6.2-astra',
        role_id TEXT,
        team_id TEXT,
        permission_mode TEXT NOT NULL DEFAULT 'auto-edit',
        pinned INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'idle',
        updated_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        sender TEXT NOT NULL,
        author_name TEXT NOT NULL,
        author_worker TEXT,
        model TEXT,
        site_name TEXT,
        content TEXT NOT NULL,
        attached_files_json TEXT,
        attachments_json TEXT,
        expert_id TEXT,
        variant_of_message_id TEXT,
        variant_kind TEXT,
        delegation_json TEXT,
        ensemble_json TEXT,
        arena_json TEXT,
        ttft_ms INTEGER,
        duration_ms INTEGER,
        cost_cny REAL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS usage_logs (
        id TEXT PRIMARY KEY,
        source TEXT NOT NULL,
        site_id TEXT,
        site_name TEXT NOT NULL,
        model TEXT NOT NULL,
        prompt_tokens INTEGER NOT NULL DEFAULT 0,
        completion_tokens INTEGER NOT NULL DEFAULT 0,
        cost_cny REAL NOT NULL DEFAULT 0,
        official_usd REAL NOT NULL DEFAULT 0,
        latency_ms INTEGER NOT NULL DEFAULT 0,
        ok INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      );
    `);
		this.safeAlter("ALTER TABLE agent_roles ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;");
		this.safeAlter("ALTER TABLE conversations ADD COLUMN workspace_path TEXT;");
		this.safeAlter("ALTER TABLE conversations ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;");
		this.safeAlter("ALTER TABLE messages ADD COLUMN attached_files_json TEXT;");
		this.safeAlter("ALTER TABLE messages ADD COLUMN attachments_json TEXT;");
		this.safeAlter("ALTER TABLE messages ADD COLUMN expert_id TEXT;");
		this.safeAlter("ALTER TABLE messages ADD COLUMN variant_of_message_id TEXT;");
		this.safeAlter("ALTER TABLE messages ADD COLUMN variant_kind TEXT;");
		this.safeAlter("ALTER TABLE messages ADD COLUMN ensemble_json TEXT;");
		this.safeAlter("ALTER TABLE messages ADD COLUMN arena_json TEXT;");
		this.safeAlter("ALTER TABLE messages ADD COLUMN ttft_ms INTEGER;");
	}
	seedDefaultsIfEmpty() {
		if (this.db.prepare("SELECT COUNT(*) as c FROM sites").get().c === 0) {
			for (const s of DEFAULT_SITES) this.insertSiteRaw({
				...s,
				balanceUsd: null,
				balanceUpdatedAt: null
			});
			for (const lot of DEFAULT_PURCHASE_LOTS) this.db.prepare(`INSERT INTO purchase_lots (id, site_id, paid_cny, received_usd, note, purchased_at)
             VALUES (?, ?, ?, ?, ?, ?)`).run(lot.id, lot.siteId, lot.paidCny, lot.receivedUsd, lot.note, lot.purchasedAt);
			for (const g of DEFAULT_GROUPS) this.upsertGroup(g);
		}
		if (this.db.prepare("SELECT COUNT(*) as c FROM official_prices").get().c === 0) for (const p of DEFAULT_OFFICIAL_PRICES) this.upsertOfficialPrice(p);
		if (this.db.prepare("SELECT COUNT(*) as c FROM agent_roles").get().c === 0) for (const r of DEFAULT_ROLES) this.upsertRole(r);
		if (this.db.prepare("SELECT COUNT(*) as c FROM teams").get().c === 0) for (const t of DEFAULT_TEAMS) this.db.prepare(`INSERT INTO teams (id, name, description, mode, member_role_ids_json, total_budget_cny)
             VALUES (?, ?, ?, ?, ?, ?)`).run(t.id, t.name, t.description, t.mode, JSON.stringify(t.memberRoleIds), t.totalBudgetCny);
		this.db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('gatewayPort', '8787')`).run();
		this.db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('theme', 'light')`).run();
		const localKey = `patter-${(0, node_crypto.randomBytes)(10).toString("hex")}`;
		this.db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('gatewayLocalKey', ?)`).run(localKey);
		if (this.db.prepare("SELECT COUNT(*) as c FROM agent_roles WHERE pinned = 1").get().c === 0) this.db.prepare(`UPDATE agent_roles SET pinned = 1 WHERE id IN ('role-planner', 'role-coder', 'role-reviewer')`).run();
		if (this.db.prepare("SELECT COUNT(*) as c FROM conversations").get().c === 0) {
			const now = (/* @__PURE__ */ new Date()).toISOString();
			this.db.prepare(`INSERT INTO conversations (
            id, title, project_name, workspace_path, mode, worker_kind, site_id, key_id, model,
            role_id, team_id, permission_mode, pinned, status, updated_at, created_at
          ) VALUES (?, ?, ?, NULL, 'direct', 'antigravity', 'site-autocode', NULL, 'gpt-6.2-astra', NULL, 'team-patter-core', 'auto-edit', 1, 'idle', ?, ?)`).run("conv-welcome", "快速上手 · 合奏与比价演示", "patter", now, now);
			this.addMessage({
				conversationId: "conv-welcome",
				sender: "user",
				authorName: "我",
				content: "@核心编码手 帮我算清楚现在 Auto-Code（¥2买$30）和 DigitalCats 怎么搭配最省钱，还要兼顾 Codex 和反重力协作"
			});
			this.addMessage({
				conversationId: "conv-welcome",
				sender: "assistant",
				authorName: "反重力 × Codex 主力开发组",
				authorWorker: "antigravity",
				model: "多模型合奏",
				siteName: "Patter 编排引擎",
				content: "**三角色合奏示例**\n以下是内置演示，未调用模型、未产生费用。价格仅作示例，网关状态请在设置中查看。\n打开灵枢舰队，选择本地 Git 仓库和分工模板，即可编排多智能体任务。",
				ensemble: {
					teamName: "反重力 × Codex 主力开发组",
					goal: "制定多中转站最优省钱分工方案",
					status: "done",
					totalCostCny: 0,
					steps: [
						{
							stepId: "s1",
							roleId: "role-planner",
							roleName: "架构规划师",
							workerKind: "antigravity",
							siteName: "本机反重力",
							model: "gemini-4-neon",
							status: "done",
							mode: "simulated",
							output: "已拆解为 4 个分工位：编码走不降智 GPT，测试走 0.03x 福利 GPT，调研走 0.2x 国产，架构与代码审查走异源反重力（0 额度消耗）。",
							ttftMs: 420,
							durationMs: 1120,
							costCny: 0
						},
						{
							stepId: "s2",
							roleId: "role-coder",
							roleName: "核心编码手",
							workerKind: "codex",
							siteName: "DigitalCats 电子猫",
							model: "gpt-6.2-astra",
							status: "done",
							mode: "simulated",
							output: "按当前实付价核算：Codex 主力建议接入 Patter 本地网关 `127.0.0.1:8787/v1`，优先路由至 DigitalCats「GPT 不降智 0.14x」（¥0.14/官方$），限流时自动切 Auto-Code「限时福利 2.8x」（¥0.187/官方$）。",
							ttftMs: 510,
							durationMs: 1460,
							costCny: 0
						},
						{
							stepId: "s3",
							roleId: "role-reviewer",
							roleName: "异源审查员",
							workerKind: "antigravity",
							siteName: "本机反重力",
							model: "claude-sonnet-5-5",
							status: "done",
							mode: "simulated",
							output: "复核通过。额外提醒：DigitalCats 面板开启了输入风险审计，若处理敏感私有密钥代码，路由应优先走 Auto-Code 或本机反重力。",
							ttftMs: 390,
							durationMs: 980,
							costCny: 0
						}
					]
				},
				ttftMs: 420,
				durationMs: 3560,
				costCny: 0
			});
		}
	}
	insertSiteRaw(s) {
		this.db.prepare(`INSERT INTO sites (
          id, name, base_url, panel_kind, openai_base, anthropic_base,
          user_concurrency, discount_windows_json, pricing_mode, has_input_audit,
          notes, balance_usd, balance_updated_at, session_enc,
          last_probe_ok, last_probe_latency_ms, last_probe_message, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`).run(s.id, s.name, s.baseUrl, s.panelKind, s.openaiBase, s.anthropicBase, s.userConcurrency, JSON.stringify(s.discountWindows), s.pricingMode, s.hasInputAudit ? 1 : 0, s.notes, s.balanceUsd, s.balanceUpdatedAt, s.lastProbeOk === null ? null : s.lastProbeOk ? 1 : 0, s.lastProbeLatencyMs, s.lastProbeMessage, s.createdAt);
	}
	mapSite(row) {
		return {
			id: String(row.id),
			name: String(row.name),
			baseUrl: String(row.base_url),
			panelKind: row.panel_kind,
			openaiBase: String(row.openai_base),
			anthropicBase: String(row.anthropic_base),
			userConcurrency: Number(row.user_concurrency),
			discountWindows: JSON.parse(String(row.discount_windows_json || "[]")),
			pricingMode: row.pricing_mode || "latest",
			hasInputAudit: Boolean(row.has_input_audit),
			notes: String(row.notes || ""),
			balanceUsd: row.balance_usd === null || row.balance_usd === void 0 ? null : Number(row.balance_usd),
			balanceUpdatedAt: row.balance_updated_at ? String(row.balance_updated_at) : null,
			hasLoginSession: Boolean(row.session_enc),
			lastProbeOk: row.last_probe_ok === null || row.last_probe_ok === void 0 ? null : Boolean(row.last_probe_ok),
			lastProbeLatencyMs: row.last_probe_latency_ms === null || row.last_probe_latency_ms === void 0 ? null : Number(row.last_probe_latency_ms),
			lastProbeMessage: row.last_probe_message ? String(row.last_probe_message) : null,
			createdAt: String(row.created_at)
		};
	}
	listSites() {
		return this.db.prepare("SELECT * FROM sites ORDER BY created_at ASC").all().map((r) => this.mapSite(r));
	}
	getSite(id) {
		const row = this.db.prepare("SELECT * FROM sites WHERE id = ?").get(id);
		return row ? this.mapSite(row) : null;
	}
	addSite(input) {
		const cleanBase = input.baseUrl.trim().replace(/\/+$/, "");
		const now = (/* @__PURE__ */ new Date()).toISOString();
		const site = {
			id: `site-${(0, node_crypto.randomUUID)().slice(0, 8)}`,
			name: input.name.trim(),
			baseUrl: cleanBase,
			panelKind: input.panelKind,
			openaiBase: cleanBase ? `${cleanBase}/v1` : "",
			anthropicBase: cleanBase,
			userConcurrency: input.userConcurrency ?? 10,
			discountWindows: [],
			pricingMode: "latest",
			hasInputAudit: false,
			notes: input.notes?.trim() ?? "",
			balanceUsd: null,
			balanceUpdatedAt: null,
			hasLoginSession: false,
			lastProbeOk: null,
			lastProbeLatencyMs: null,
			lastProbeMessage: null,
			createdAt: now
		};
		this.insertSiteRaw(site);
		if (input.paidCny !== void 0 && input.receivedUsd && input.receivedUsd > 0) this.addPurchaseLot({
			siteId: site.id,
			paidCny: input.paidCny,
			receivedUsd: input.receivedUsd,
			note: "建站初始录入"
		});
		return site;
	}
	updateSite(id, patch) {
		const current = this.getSite(id);
		if (!current) throw new Error(`Site not found: ${id}`);
		const baseUrl = patch.baseUrl !== void 0 ? patch.baseUrl.trim().replace(/\/+$/, "") : current.baseUrl;
		const next = {
			...current,
			...patch,
			baseUrl,
			openaiBase: baseUrl ? `${baseUrl}/v1` : "",
			anthropicBase: baseUrl
		};
		this.db.prepare(`UPDATE sites SET
          name = ?, base_url = ?, panel_kind = ?, openai_base = ?, anthropic_base = ?,
          user_concurrency = ?, pricing_mode = ?, has_input_audit = ?, notes = ?,
          balance_usd = ?, balance_updated_at = ?,
          last_probe_ok = ?, last_probe_latency_ms = ?, last_probe_message = ?
         WHERE id = ?`).run(next.name, next.baseUrl, next.panelKind, next.openaiBase, next.anthropicBase, next.userConcurrency, next.pricingMode, next.hasInputAudit ? 1 : 0, next.notes, next.balanceUsd, next.balanceUpdatedAt, next.lastProbeOk === null ? null : next.lastProbeOk ? 1 : 0, next.lastProbeLatencyMs, next.lastProbeMessage, id);
		return this.getSite(id);
	}
	saveSiteSession(siteId, tokenPlain) {
		const encrypted = tokenPlain ? this.vault.encrypt(tokenPlain) : null;
		this.db.prepare("UPDATE sites SET session_enc = ? WHERE id = ?").run(encrypted, siteId);
	}
	getSiteSessionPlain(siteId) {
		const row = this.db.prepare("SELECT session_enc FROM sites WHERE id = ?").get(siteId);
		if (!row || !row.session_enc) return null;
		return this.vault.decrypt(String(row.session_enc));
	}
	deleteSite(id) {
		this.db.prepare("DELETE FROM sites WHERE id = ?").run(id);
	}
	listPurchaseLots() {
		return this.db.prepare("SELECT * FROM purchase_lots ORDER BY purchased_at DESC").all().map((r) => ({
			id: String(r.id),
			siteId: String(r.site_id),
			paidCny: Number(r.paid_cny),
			receivedUsd: Number(r.received_usd),
			note: String(r.note || ""),
			purchasedAt: String(r.purchased_at)
		}));
	}
	addPurchaseLot(input) {
		const lot = {
			id: `lot-${(0, node_crypto.randomUUID)().slice(0, 8)}`,
			siteId: input.siteId,
			paidCny: input.paidCny,
			receivedUsd: input.receivedUsd,
			note: input.note.trim(),
			purchasedAt: (/* @__PURE__ */ new Date()).toISOString()
		};
		this.db.prepare(`INSERT INTO purchase_lots (id, site_id, paid_cny, received_usd, note, purchased_at)
         VALUES (?, ?, ?, ?, ?, ?)`).run(lot.id, lot.siteId, lot.paidCny, lot.receivedUsd, lot.note, lot.purchasedAt);
		return lot;
	}
	deletePurchaseLot(id) {
		this.db.prepare("DELETE FROM purchase_lots WHERE id = ?").run(id);
	}
	listGroups() {
		return this.db.prepare("SELECT * FROM site_groups ORDER BY site_id ASC, multiplier ASC").all().map((r) => ({
			id: String(r.id),
			siteId: String(r.site_id),
			groupName: String(r.group_name),
			vendor: r.vendor,
			multiplier: Number(r.multiplier),
			billingMode: r.billing_mode || "token",
			perImageUsd: r.per_image_usd === null || r.per_image_usd === void 0 ? null : Number(r.per_image_usd),
			qualityTags: JSON.parse(String(r.quality_tags_json || "[]")),
			models: JSON.parse(String(r.models_json || "[]")),
			notes: String(r.notes || ""),
			updatedAt: String(r.updated_at)
		}));
	}
	upsertGroup(input) {
		const id = input.id?.trim() || `grp-${(0, node_crypto.randomUUID)().slice(0, 8)}`;
		const updatedAt = (/* @__PURE__ */ new Date()).toISOString();
		this.db.prepare(`INSERT INTO site_groups (
          id, site_id, group_name, vendor, multiplier, billing_mode,
          per_image_usd, quality_tags_json, models_json, notes, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          site_id = excluded.site_id,
          group_name = excluded.group_name,
          vendor = excluded.vendor,
          multiplier = excluded.multiplier,
          billing_mode = excluded.billing_mode,
          per_image_usd = excluded.per_image_usd,
          quality_tags_json = excluded.quality_tags_json,
          models_json = excluded.models_json,
          notes = excluded.notes,
          updated_at = excluded.updated_at`).run(id, input.siteId, input.groupName.trim(), input.vendor, input.multiplier, input.billingMode, input.perImageUsd, JSON.stringify(input.qualityTags), JSON.stringify(input.models), input.notes.trim(), updatedAt);
		return {
			...input,
			id,
			groupName: input.groupName.trim(),
			notes: input.notes.trim(),
			updatedAt
		};
	}
	deleteGroup(id) {
		this.db.prepare("DELETE FROM site_groups WHERE id = ?").run(id);
	}
	listOfficialPrices() {
		return this.db.prepare("SELECT * FROM official_prices ORDER BY vendor ASC, model ASC").all().map((r) => ({
			model: String(r.model),
			vendor: r.vendor,
			inputUsdPer1M: Number(r.input_usd_per_1m),
			outputUsdPer1M: Number(r.output_usd_per_1m),
			cacheReadUsdPer1M: Number(r.cache_read_usd_per_1m),
			contextWindow: String(r.context_window || "")
		}));
	}
	upsertOfficialPrice(input) {
		this.db.prepare(`INSERT INTO official_prices (model, vendor, input_usd_per_1m, output_usd_per_1m, cache_read_usd_per_1m, context_window)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(model) DO UPDATE SET
           vendor = excluded.vendor,
           input_usd_per_1m = excluded.input_usd_per_1m,
           output_usd_per_1m = excluded.output_usd_per_1m,
           cache_read_usd_per_1m = excluded.cache_read_usd_per_1m,
           context_window = excluded.context_window`).run(input.model.trim(), input.vendor, input.inputUsdPer1M, input.outputUsdPer1M, input.cacheReadUsdPer1M, input.contextWindow.trim());
		return {
			...input,
			model: input.model.trim()
		};
	}
	listApiKeys() {
		return this.db.prepare("SELECT * FROM api_keys ORDER BY created_at DESC").all().map((r) => ({
			id: String(r.id),
			siteId: String(r.site_id),
			groupId: r.group_id ? String(r.group_id) : null,
			label: String(r.label),
			keyTail: String(r.key_tail),
			enabled: Boolean(r.enabled),
			lastTestedAt: r.last_tested_at ? String(r.last_tested_at) : null,
			lastTestOk: r.last_test_ok === null || r.last_test_ok === void 0 ? null : Boolean(r.last_test_ok),
			createdAt: String(r.created_at)
		}));
	}
	addApiKey(input) {
		const cleanKey = input.apiKey.trim();
		const id = `key-${(0, node_crypto.randomUUID)().slice(0, 8)}`;
		const keyEnc = this.vault.encrypt(cleanKey);
		const keyTail = this.vault.maskSecret(cleanKey);
		const createdAt = (/* @__PURE__ */ new Date()).toISOString();
		this.db.prepare(`INSERT INTO api_keys (id, site_id, group_id, label, key_enc, key_tail, enabled, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?)`).run(id, input.siteId, input.groupId, input.label.trim() || "未命名密钥", keyEnc, keyTail, createdAt);
		return {
			id,
			siteId: input.siteId,
			groupId: input.groupId,
			label: input.label.trim() || "未命名密钥",
			keyTail,
			enabled: true,
			lastTestedAt: null,
			lastTestOk: null,
			createdAt
		};
	}
	getApiKeyPlain(id) {
		const row = this.db.prepare("SELECT * FROM api_keys WHERE id = ?").get(id);
		if (!row) return null;
		return {
			record: {
				id: String(row.id),
				siteId: String(row.site_id),
				groupId: row.group_id ? String(row.group_id) : null,
				label: String(row.label),
				keyTail: String(row.key_tail),
				enabled: Boolean(row.enabled),
				lastTestedAt: row.last_tested_at ? String(row.last_tested_at) : null,
				lastTestOk: row.last_test_ok === null || row.last_test_ok === void 0 ? null : Boolean(row.last_test_ok),
				createdAt: String(row.created_at)
			},
			plainKey: this.vault.decrypt(String(row.key_enc))
		};
	}
	markKeyTest(id, ok) {
		this.db.prepare("UPDATE api_keys SET last_tested_at = ?, last_test_ok = ? WHERE id = ?").run((/* @__PURE__ */ new Date()).toISOString(), ok ? 1 : 0, id);
	}
	deleteApiKey(id) {
		this.db.prepare("DELETE FROM api_keys WHERE id = ?").run(id);
	}
	listRoles() {
		return this.db.prepare("SELECT * FROM agent_roles ORDER BY pinned DESC, id ASC").all().map((r) => ({
			id: String(r.id),
			name: String(r.name),
			avatar: String(r.avatar),
			color: String(r.color),
			workerKind: r.worker_kind,
			preferredModel: String(r.preferred_model),
			scenario: r.scenario,
			minQualityTags: JSON.parse(String(r.min_quality_tags_json || "[]")),
			budgetCnyPerTask: Number(r.budget_cny_per_task),
			systemPrompt: String(r.system_prompt || ""),
			tools: JSON.parse(String(r.tools_json || "[]")),
			pinned: Boolean(r.pinned)
		}));
	}
	upsertRole(role) {
		const id = role.id?.trim() || `role-${(0, node_crypto.randomUUID)().slice(0, 8)}`;
		this.db.prepare(`INSERT INTO agent_roles (
          id, name, avatar, color, worker_kind, preferred_model, scenario,
          min_quality_tags_json, budget_cny_per_task, system_prompt, tools_json, pinned
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          avatar = excluded.avatar,
          color = excluded.color,
          worker_kind = excluded.worker_kind,
          preferred_model = excluded.preferred_model,
          scenario = excluded.scenario,
          min_quality_tags_json = excluded.min_quality_tags_json,
          budget_cny_per_task = excluded.budget_cny_per_task,
          system_prompt = excluded.system_prompt,
          tools_json = excluded.tools_json,
          pinned = excluded.pinned`).run(id, role.name.trim(), role.avatar || "✨", role.color || "#0F8B8D", role.workerKind, role.preferredModel.trim(), role.scenario, JSON.stringify(role.minQualityTags), role.budgetCnyPerTask, role.systemPrompt, JSON.stringify(role.tools), role.pinned ? 1 : 0);
		return {
			...role,
			id
		};
	}
	deleteRole(id) {
		this.db.prepare("DELETE FROM agent_roles WHERE id = ?").run(id);
	}
	listTeams() {
		return this.db.prepare("SELECT * FROM teams ORDER BY id ASC").all().map((r) => ({
			id: String(r.id),
			name: String(r.name),
			description: String(r.description || ""),
			mode: r.mode,
			memberRoleIds: JSON.parse(String(r.member_role_ids_json || "[]")),
			totalBudgetCny: Number(r.total_budget_cny)
		}));
	}
	mapConversation(row) {
		const rawMode = String(row.mode || "direct");
		const mode = rawMode === "ensemble" || rawMode === "team" ? "ensemble" : rawMode === "arena" ? "arena" : "direct";
		const rawPermV3 = String(row.permission_mode_v3 || "ask");
		const permissionModeV3 = rawPermV3 === "workspace_auto" || rawPermV3 === "full_access" ? rawPermV3 : "ask";
		const rawEffort = String(row.reasoning_effort || "high");
		const reasoningEffort = rawEffort === "off" || rawEffort === "low" || rawEffort === "medium" || rawEffort === "high" || rawEffort === "xhigh" ? rawEffort : "high";
		const rawBudget = Number(row.context_budget_k ?? 128);
		const contextBudgetK = rawBudget === 32 || rawBudget === 128 || rawBudget === 200 || rawBudget === 1e3 ? rawBudget : 128;
		return {
			id: String(row.id),
			title: String(row.title),
			projectName: String(row.project_name || "patter"),
			workspacePath: row.workspace_path ? String(row.workspace_path) : null,
			mode,
			workerKind: row.worker_kind || "antigravity",
			siteId: row.site_id ? String(row.site_id) : null,
			keyId: row.key_id ? String(row.key_id) : null,
			model: String(row.model || "gpt-6.2-astra"),
			roleId: row.role_id ? String(row.role_id) : null,
			teamId: row.team_id ? String(row.team_id) : null,
			expertId: row.expert_id ? String(row.expert_id) : "builtin.general",
			routeOfferId: row.route_offer_id ? String(row.route_offer_id) : null,
			reasoningEffort,
			contextBudgetK,
			permissionMode: row.permission_mode || "auto-edit",
			permissionModeV3,
			pinned: Boolean(row.pinned),
			status: row.status || "idle",
			updatedAt: String(row.updated_at),
			createdAt: String(row.created_at)
		};
	}
	listConversations() {
		return this.db.prepare("SELECT * FROM conversations ORDER BY pinned DESC, updated_at DESC").all().map((r) => this.mapConversation(r));
	}
	getConversation(id) {
		const row = this.db.prepare("SELECT * FROM conversations WHERE id = ?").get(id);
		return row ? this.mapConversation(row) : null;
	}
	createConversation(input) {
		const now = (/* @__PURE__ */ new Date()).toISOString();
		const id = `conv-${(0, node_crypto.randomUUID)().slice(0, 8)}`;
		const permV3 = input.permissionModeV3 ?? this.v3.getDefaultPermissionMode();
		this.db.prepare(`INSERT INTO conversations (
          id, title, project_name, workspace_path, mode, worker_kind, site_id, key_id, model,
          role_id, team_id, expert_id, route_offer_id, reasoning_effort, context_budget_k,
          permission_mode, permission_mode_v3, pinned, status, updated_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'auto-edit', ?, 0, 'idle', ?, ?)`).run(id, input.title?.trim() || "新任务", input.projectName?.trim() || "patter", input.workspacePath ?? null, input.mode || "direct", input.workerKind || "antigravity", input.siteId ?? "site-autocode", input.keyId ?? null, input.model || "gpt-6.2-astra", input.roleId ?? null, input.teamId ?? null, input.expertId || "builtin.general", input.routeOfferId ?? null, input.reasoningEffort || "high", input.contextBudgetK || 128, permV3, now, now);
		return this.getConversation(id);
	}
	updateConversation(id, patch) {
		const cur = this.getConversation(id);
		if (!cur) throw new Error(`Conversation not found: ${id}`);
		const next = {
			...cur,
			...patch,
			updatedAt: (/* @__PURE__ */ new Date()).toISOString()
		};
		this.db.prepare(`UPDATE conversations SET
          title = ?, project_name = ?, workspace_path = ?, mode = ?, worker_kind = ?, site_id = ?, key_id = ?,
          model = ?, expert_id = ?, route_offer_id = ?, reasoning_effort = ?, context_budget_k = ?,
          permission_mode = ?, permission_mode_v3 = ?, pinned = ?, status = ?, updated_at = ?
         WHERE id = ?`).run(next.title, next.projectName, next.workspacePath, next.mode, next.workerKind, next.siteId, next.keyId, next.model, next.expertId || "builtin.general", next.routeOfferId ?? null, next.reasoningEffort || "high", next.contextBudgetK || 128, next.permissionMode, next.permissionModeV3 || "ask", next.pinned ? 1 : 0, next.status, next.updatedAt, id);
		return this.getConversation(id);
	}
	deleteConversation(id) {
		this.db.prepare("DELETE FROM conversations WHERE id = ?").run(id);
	}
	mapMessage(r) {
		return {
			id: String(r.id),
			conversationId: String(r.conversation_id),
			sender: r.sender,
			authorName: String(r.author_name),
			authorWorker: r.author_worker ? r.author_worker : void 0,
			model: r.model ? String(r.model) : void 0,
			siteName: r.site_name ? String(r.site_name) : void 0,
			content: String(r.content),
			attachedFiles: r.attached_files_json ? JSON.parse(String(r.attached_files_json)) : void 0,
			attachments: r.attachments_json ? JSON.parse(String(r.attachments_json)) : void 0,
			expertId: r.expert_id ? String(r.expert_id) : null,
			variantOfMessageId: r.variant_of_message_id ? String(r.variant_of_message_id) : null,
			variantKind: r.variant_kind ?? null,
			delegation: r.delegation_json ? JSON.parse(String(r.delegation_json)) : null,
			ensemble: r.ensemble_json ? JSON.parse(String(r.ensemble_json)) : null,
			arena: r.arena_json ? JSON.parse(String(r.arena_json)) : null,
			ttftMs: r.ttft_ms === null || r.ttft_ms === void 0 ? null : Number(r.ttft_ms),
			durationMs: r.duration_ms === null || r.duration_ms === void 0 ? null : Number(r.duration_ms),
			costCny: r.cost_cny === null || r.cost_cny === void 0 ? null : Number(r.cost_cny),
			createdAt: String(r.created_at)
		};
	}
	listMessages(conversationId) {
		return this.db.prepare("SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC").all(conversationId).map((r) => this.mapMessage(r));
	}
	getMessage(messageId) {
		const row = this.db.prepare("SELECT * FROM messages WHERE id = ?").get(messageId);
		return row ? this.mapMessage(row) : null;
	}
	addMessage(input) {
		const id = input.id || `msg-${(0, node_crypto.randomUUID)().slice(0, 8)}`;
		const createdAt = (/* @__PURE__ */ new Date()).toISOString();
		this.db.prepare(`INSERT INTO messages (
          id, conversation_id, sender, author_name, author_worker, model, site_name,
          content, attached_files_json, attachments_json, expert_id, variant_of_message_id, variant_kind,
          delegation_json, ensemble_json, arena_json,
          ttft_ms, duration_ms, cost_cny, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, input.conversationId, input.sender, input.authorName, input.authorWorker ?? null, input.model ?? null, input.siteName ?? null, input.content, input.attachedFiles?.length ? JSON.stringify(input.attachedFiles) : null, input.attachments?.length ? JSON.stringify(input.attachments) : null, input.expertId ?? null, input.variantOfMessageId ?? null, input.variantKind ?? null, input.delegation ? JSON.stringify(input.delegation) : null, input.ensemble ? JSON.stringify(input.ensemble) : null, input.arena ? JSON.stringify(input.arena) : null, input.ttftMs ?? null, input.durationMs ?? null, input.costCny ?? null, createdAt);
		this.db.prepare("UPDATE conversations SET updated_at = ? WHERE id = ?").run(createdAt, input.conversationId);
		return this.getMessage(id);
	}
	updateMessage(id, patch) {
		const cur = this.getMessage(id);
		if (!cur) throw new Error(`Message not found: ${id}`);
		const next = {
			...cur,
			...patch
		};
		this.db.prepare(`UPDATE messages SET
          content = ?, site_name = ?, delegation_json = ?, ensemble_json = ?, arena_json = ?,
          ttft_ms = ?, duration_ms = ?, cost_cny = ?
         WHERE id = ?`).run(next.content, next.siteName ?? null, next.delegation ? JSON.stringify(next.delegation) : null, next.ensemble ? JSON.stringify(next.ensemble) : null, next.arena ? JSON.stringify(next.arena) : null, next.ttftMs ?? null, next.durationMs ?? null, next.costCny ?? null, id);
		return this.getMessage(id);
	}
	exportConversationMarkdown(conversationId) {
		const conv = this.getConversation(conversationId);
		if (!conv) return "";
		const msgs = this.listMessages(conversationId);
		const lines = [
			`# ${conv.title}`,
			"",
			`> 导出自 Patter（淅语）· 项目：${conv.projectName}`,
			""
		];
		for (const m of msgs) {
			lines.push(`## ${m.sender === "user" ? "我" : m.authorName}${m.model ? ` (${m.model})` : ""}`);
			lines.push("");
			lines.push(m.content);
			if (m.ensemble) {
				lines.push("");
				for (const s of m.ensemble.steps) {
					lines.push(`### ${s.roleName} · ${s.siteName} (${s.model})`);
					lines.push(s.output);
					lines.push("");
				}
			}
			if (m.arena) {
				lines.push("");
				lines.push(`### 擂台 A · ${m.arena.left.siteName} (${m.arena.left.model})`);
				lines.push(m.arena.left.content);
				lines.push("");
				lines.push(`### 擂台 B · ${m.arena.right.siteName} (${m.arena.right.model})`);
				lines.push(m.arena.right.content);
			}
			lines.push("");
		}
		return lines.join("\n");
	}
	recordUsage(entry) {
		const id = `usg-${(0, node_crypto.randomUUID)().slice(0, 8)}`;
		const createdAt = (/* @__PURE__ */ new Date()).toISOString();
		this.db.prepare(`INSERT INTO usage_logs (
          id, source, site_id, site_name, model, prompt_tokens, completion_tokens,
          cost_cny, official_usd, latency_ms, ok, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, entry.source, entry.siteId, entry.siteName, entry.model, entry.promptTokens, entry.completionTokens, entry.costCny, entry.officialUsd, entry.latencyMs, entry.ok ? 1 : 0, createdAt);
		return {
			...entry,
			id,
			createdAt
		};
	}
	listRecentUsage(limit = 40) {
		return this.db.prepare("SELECT * FROM usage_logs ORDER BY created_at DESC LIMIT ?").all(limit).map((r) => ({
			id: String(r.id),
			source: r.source,
			siteId: r.site_id ? String(r.site_id) : null,
			siteName: String(r.site_name),
			model: String(r.model),
			promptTokens: Number(r.prompt_tokens),
			completionTokens: Number(r.completion_tokens),
			costCny: Number(r.cost_cny),
			officialUsd: Number(r.official_usd),
			latencyMs: Number(r.latency_ms),
			ok: Boolean(r.ok),
			createdAt: String(r.created_at)
		}));
	}
	getUsageTodaySummary() {
		const todayPrefix = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
		const row = this.db.prepare(`SELECT
           COUNT(*) as cnt,
           COALESCE(SUM(cost_cny), 0) as cny,
           COALESCE(SUM(official_usd), 0) as official_usd,
           COALESCE(SUM(prompt_tokens + completion_tokens), 0) as toks
         FROM usage_logs
         WHERE created_at LIKE ?`).get(`${todayPrefix}%`);
		const totalCostCny = Number(row.cny || 0);
		const officialCny = Number(row.official_usd || 0) * 7.2;
		return {
			requestCount: Number(row.cnt || 0),
			totalCostCny,
			estimatedSavedCny: Math.max(0, officialCny - totalCostCny),
			totalTokens: Number(row.toks || 0)
		};
	}
	exportPriceBook() {
		return {
			schemaVersion: 1,
			exportedAt: (/* @__PURE__ */ new Date()).toISOString(),
			app: "Patter (淅语)",
			sites: this.listSites().map((s) => ({
				id: s.id,
				name: s.name,
				baseUrl: s.baseUrl,
				panelKind: s.panelKind,
				userConcurrency: s.userConcurrency,
				discountWindows: s.discountWindows,
				pricingMode: s.pricingMode,
				hasInputAudit: s.hasInputAudit,
				notes: s.notes
			})),
			purchaseLots: this.listPurchaseLots(),
			groups: this.listGroups(),
			officialPrices: this.listOfficialPrices()
		};
	}
	importPriceBook(book) {
		let sitesAdded = 0;
		let lotsAdded = 0;
		let groupsAdded = 0;
		const existingSites = new Set(this.listSites().map((s) => s.id));
		for (const s of book.sites || []) if (!existingSites.has(s.id)) {
			const cleanBase = (s.baseUrl || "").trim().replace(/\/+$/, "");
			this.insertSiteRaw({
				...s,
				baseUrl: cleanBase,
				openaiBase: cleanBase ? `${cleanBase}/v1` : "",
				anthropicBase: cleanBase,
				balanceUsd: null,
				balanceUpdatedAt: null,
				hasLoginSession: false,
				lastProbeOk: null,
				lastProbeLatencyMs: null,
				lastProbeMessage: null,
				createdAt: (/* @__PURE__ */ new Date()).toISOString()
			});
			existingSites.add(s.id);
			sitesAdded++;
		}
		const existingLots = new Set(this.listPurchaseLots().map((l) => l.id));
		for (const lot of book.purchaseLots || []) if (existingSites.has(lot.siteId) && !existingLots.has(lot.id)) {
			this.db.prepare(`INSERT INTO purchase_lots (id, site_id, paid_cny, received_usd, note, purchased_at)
             VALUES (?, ?, ?, ?, ?, ?)`).run(lot.id, lot.siteId, lot.paidCny, lot.receivedUsd, lot.note || "", lot.purchasedAt || (/* @__PURE__ */ new Date()).toISOString());
			lotsAdded++;
		}
		for (const g of book.groups || []) if (existingSites.has(g.siteId)) {
			this.upsertGroup(g);
			groupsAdded++;
		}
		for (const p of book.officialPrices || []) this.upsertOfficialPrice(p);
		return {
			sitesAdded,
			lotsAdded,
			groupsAdded
		};
	}
	getSetting(key, fallback) {
		const row = this.db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
		return row ? String(row.value) : fallback;
	}
	setSetting(key, value) {
		this.db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(key, value);
	}
	getTheme() {
		const t = this.getSetting("theme", "light");
		return t === "dark" || t === "paper" ? t : "light";
	}
	getDbSizeBytes() {
		return (0, node_fs.existsSync)(this.dbPath) ? (0, node_fs.statSync)(this.dbPath).size : 0;
	}
	backupDatabase() {
		const backupDir = (0, node_path.join)(this.dataDir, "backups");
		(0, node_fs.mkdirSync)(backupDir, { recursive: true });
		const stamp = (/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-").slice(0, 19);
		const dest = (0, node_path.join)(backupDir, `patter-${stamp}.db`);
		this.db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
		(0, node_fs.copyFileSync)(this.dbPath, dest);
		return dest;
	}
	close() {
		// Idempotent: before-quit and window-all-closed both reach here.
		if (this.closed) return;
		this.closed = true;
		if (this.stage12?.hardeningEnabled) {
			try { sqliteHardening.prepareSqliteShutdown(this.db); } catch {}
		}
		this.db.close();
	}
};
module.exports = { PatterDatabase };
