#!/usr/bin/env node
"use strict";
/**
 * Safe batch feature-flag manager for Patter · 淅语 user database.
 *
 * Usage:
 *   node tools/apply-safe-flags.cjs                # enable verified safe batches 1-4 (42 flags)
 *   node tools/apply-safe-flags.cjs --suzhou-only  # enable only suzhouUi (visual, reversible)
 *   node tools/apply-safe-flags.cjs --reset-off    # turn all 51 feature.* flags back to false
 *   node tools/apply-safe-flags.cjs --db=<path>    # target a specific patter.db
 */
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const BATCHES = {
	batch1Visual: ["suzhouUi"],
	batch2Core: [
		"sqliteHardening",
		"secureIpc",
		"hardenMainWindow",
		"hardenThirdPartyLoginWindow",
		"externalUrlIdnGuard",
		"gatewayHostGuard",
		"gatewayBodyLimit",
		"gatewayUsageMeter",
		"gatewayForwardHeaders",
		"gatewayCircuitBreaker",
		"gatewayStreamUsageInject",
		"protocolCompat",
		"proxyBypassPrivate",
		"sseIdleWatchdog",
		"relayAdminHeaders",
		"streamCoalescing",
		"smartMemoryRetrieval",
		"attachmentTextDecode",
		"attachmentImageOptimize",
		"multimodalPipeline",
		"workspaceIntelligence",
		"adaptiveEnhancer"
	],
	batch3Workstation: [
		"unifiedApproval",
		"undoCheckpoints",
		"skillBundleInstall",
		"engineeringTools",
		"worktreeIsolation",
		"acpReviewPipeline",
		"crossToolConfigSync",
		"workstationDb",
		"nativeAgentRuntime",
		"localScriptTools",
		"windowsGuiAutomation",
		"workflowScheduler",
		"workstationHud",
		"workstationStudio"
	],
	batch4Ecosystem: [
		"designRegistry",
		"engineeringHarness",
		"agentFleet",
		"openUiCards",
		"editorialDiagrams"
	]
};

const KEPT_OFF = [
	// 3 locked destructive / downgrade-unsafe flags
	"dbMaintenance",
	"vaultV2Write",
	"attachmentOrphanSweep",
	// 6 flags requiring explicit user setup / credentials / allowlists
	"gatewayAuth",
	"gatewayCorsStrict",
	"vaultStrictNoPlaintext",
	"promptCacheSticky",
	"mcpClientTools",
	"imRemoteBridge"
];

const dbArg = process.argv.find((a) => a.startsWith("--db="))?.slice(5);
const dbPath = dbArg || path.join(process.env.APPDATA || "", "patter", "data", "patter.db");
if (!dbPath || !fs.existsSync(dbPath)) {
	console.error(`patter.db not found at: ${dbPath}`);
	process.exit(1);
}

const backupDir = path.join(path.dirname(dbPath), "backups");
fs.mkdirSync(backupDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const backupPath = path.join(backupDir, `pre-flags-${stamp}.db`);
fs.copyFileSync(dbPath, backupPath);

const resetOff = process.argv.includes("--reset-off");
const suzhouOnly = process.argv.includes("--suzhou-only");

const toEnable = resetOff
	? []
	: suzhouOnly
		? [...BATCHES.batch1Visual]
		: [
			...BATCHES.batch1Visual,
			...BATCHES.batch2Core,
			...BATCHES.batch3Workstation,
			...BATCHES.batch4Ecosystem
		];
const allFlags = [
	...BATCHES.batch1Visual,
	...BATCHES.batch2Core,
	...BATCHES.batch3Workstation,
	...BATCHES.batch4Ecosystem,
	...KEPT_OFF
];

const db = new DatabaseSync(dbPath);
try {
	db.exec("CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
	const upsert = db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)");
	const enableSet = new Set(toEnable);
	for (const name of allFlags) {
		upsert.run(`feature.${name}`, enableSet.has(name) ? "true" : "false");
	}
	console.log(JSON.stringify({
		ok: true,
		dbPath,
		backupPath,
		mode: resetOff ? "reset-off" : suzhouOnly ? "suzhou-only" : "safe-batches-1-to-4",
		enabledCount: toEnable.length,
		keptOffCount: allFlags.length - toEnable.length,
		keptOff: allFlags.filter((f) => !enableSet.has(f))
	}, null, 2));
} finally {
	db.close();
}
