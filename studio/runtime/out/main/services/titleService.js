"use strict";

const { sql: TITLE_META_SCHEMA } = require("../db/p621Schema/30-title-meta.js");

const PLACEHOLDER_TITLES = Object.freeze([
	"新灵枢任务",
	"新任务",
	"新会话"
]);

const TITLE_MAX_WIDTH = 40;
const TITLE_MAX_ATTEMPTS = 3;
const TITLE_SECRET_MASK = "（密钥已隐藏）";
const titleDatabaseStates = new WeakMap();

function isPlaceholderTitle(title) {
	if (typeof title !== "string") return false;

	const value = title.trim();

	return value === "新灵枢任务"
		|| value === "新任务"
		|| value.startsWith("新会话");
}

function redactTitleSecrets(value) {
	return String(value ?? "")
		.replace(/\b(?:sk|rk|pk|ghp|gho|github_pat|xox[baprs])[-_][A-Za-z0-9._-]{8,}/gi, TITLE_SECRET_MASK)
		.replace(/\bBearer\s+[A-Za-z0-9._-]{8,}/gi, TITLE_SECRET_MASK)
		.replace(/[A-Za-z0-9+/]{32,}={0,2}/g, TITLE_SECRET_MASK);
}

function cleanTitleControls(value) {
	return String(value ?? "")
		.replace(/\t/g, " ")
		.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, "")
		.replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, "");
}

function titleCharWidth(char) {
	const cp = char.codePointAt(0);

	if (cp === undefined) return 0;

	if (
		cp === 0x200D
		|| (cp >= 0x0300 && cp <= 0x036F)
		|| (cp >= 0xFE00 && cp <= 0xFE0F)
	) {
		return 0;
	}

	if (
		(cp >= 0x1100 && cp <= 0x115F)
		|| cp === 0x2329
		|| cp === 0x232A
		|| (cp >= 0x2E80 && cp <= 0xA4CF)
		|| (cp >= 0xAC00 && cp <= 0xD7A3)
		|| (cp >= 0xF900 && cp <= 0xFAFF)
		|| (cp >= 0xFE10 && cp <= 0xFE19)
		|| (cp >= 0xFE30 && cp <= 0xFE6F)
		|| (cp >= 0xFF01 && cp <= 0xFF60)
		|| (cp >= 0xFFE0 && cp <= 0xFFE6)
		|| (cp >= 0x1F300 && cp <= 0x1FAFF)
		|| (cp >= 0x20000 && cp <= 0x3FFFD)
	) {
		return 2;
	}

	return 1;
}

function titleDisplayWidth(value) {
	let width = 0;

	for (const char of value) {
		width += titleCharWidth(char);
	}

	return width;
}

function stripTitleTail(value) {
	return value
		.trim()
		.replace(/[\s，,。.!！?？;；:：、…]+$/gu, "")
		.trim();
}

function truncateTitle(value) {
	const normalized = stripTitleTail(value);

	if (titleDisplayWidth(normalized) <= TITLE_MAX_WIDTH) {
		return normalized;
	}

	const chars = [];
	let width = 0;
	let punctuationIndex = -1;
	let punctuationWidth = -1;

	for (const char of normalized) {
		const nextWidth = width + titleCharWidth(char);

		if (nextWidth > TITLE_MAX_WIDTH) break;

		if (/[，,。;；:：!?！？、]/u.test(char)) {
			punctuationIndex = chars.length;
			punctuationWidth = width;
		}

		chars.push(char);
		width = nextWidth;
	}

	let result;

	if (
		punctuationIndex > 0
		&& punctuationWidth >= TITLE_MAX_WIDTH - 6
	) {
		result = chars.slice(0, punctuationIndex).join("");
	} else {
		result = chars.join("");
	}

	const openMask = result.lastIndexOf("（密");

	if (
		openMask >= 0
		&& !result.slice(openMask).includes("）")
		&& normalized.slice(openMask).startsWith(TITLE_SECRET_MASK)
	) {
		result = result.slice(0, openMask);
	}

	result = stripTitleTail(result);

	return result ? `${result}…` : TITLE_SECRET_MASK;
}

function removeTitleCodeFences(text) {
	const lines = String(text ?? "")
		.replace(/\r\n?/g, "\n")
		.split("\n");

	const result = [];
	let fenceChar = "";
	let fenceLength = 0;

	for (const line of lines) {
		if (fenceChar) {
			const close = line.match(/^ {0,3}(`{3,}|~{3,})[ \t]*$/);

			if (
				close
				&& close[1][0] === fenceChar
				&& close[1].length >= fenceLength
			) {
				fenceChar = "";
				fenceLength = 0;
			}

			continue;
		}

		const open = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);

		if (open) {
			fenceChar = open[1][0];
			fenceLength = open[1].length;
			continue;
		}

		result.push(line);
	}

	return result;
}

function replaceTitleUrls(value) {
	return value.replace(
		/https?:\/\/[^\s<>"'`，。！？；、（）【】]+/giu,
		(raw) => {
			const url = raw.replace(/[.,;!?:)\]}]+$/g, "");

			try {
				return new URL(url).hostname;
			} catch {
				return "";
			}
		}
	);
}

function removeTitlePrefixes(value) {
	let current = value.trim();

	for (let i = 0; i < 24; i += 1) {
		const previous = current;

		current = current
			.replace(/^@(?:\[[^\]\r\n]+\]|[^\s@，,：:。！？!?]+)[\s，,：:]*/u, "")
			.replace(/^\/[A-Za-z][A-Za-z0-9_.-]*(?:@[A-Za-z0-9_]+)?(?=\s|$)\s*/u, "")
			.replace(/^(?:能不能|你能不能|你能|帮我|麻烦|请问|请(?!求|假|款|示))[\s，,：:]*/u, "")
			.replace(/^(?:please|can\s+you|could\s+you)\b[\s,：:]*/iu, "")
			.trim();

		if (current === previous) break;
	}

	return current;
}

function normalizeTitleLine(line) {
	let value = cleanTitleControls(line).trim();

	if (!value) return "";

	if (/^(?:[-*_]\s*){3,}$/.test(value)) {
		return "";
	}

	value = value
		.replace(/^\s*(?:>\s*)+/u, "")
		.replace(/^\s*#{1,6}\s+/u, "")
		.replace(/^\s*(?:[-+*]|\d+[.)])\s+/u, "")
		.replace(/^\[[ xX]\]\s+/u, "")
		.replace(/!\[([^\]]*)\]\([^)]*\)/gu, "$1")
		.replace(/\[([^\]]+)\]\([^)]*\)/gu, "$1")
		.replace(/<((?:https?):\/\/[^>]+)>/giu, "$1")
		.replace(/`+([^`]+)`+/gu, "$1")
		.replace(/\*\*([^*]+)\*\*/gu, "$1")
		.replace(/__([^_]+)__/gu, "$1")
		.replace(/~~([^~]+)~~/gu, "$1")
		.replace(/(^|\s)\*([^*\r\n]+)\*(?=\s|$|[，。！？])/gu, "$1$2")
		.replace(/(^|\s)_([^_\r\n]+)_(?=\s|$|[，。！？])/gu, "$1$2")
		.replace(/\\([\\`*_[\]{}()#+.!|>-])/gu, "$1")
		.replace(/\s+#+\s*$/u, "")
		.trim();

	value = replaceTitleUrls(value);
	value = redactTitleSecrets(value);
	value = removeTitlePrefixes(value);

	return value.replace(/\s+/gu, " ").trim();
}

function deriveTitle(text, opts = {}) {
	const lines = removeTitleCodeFences(
		typeof text === "string" ? text : ""
	);

	const candidates = [];

	for (const line of lines) {
		const normalized = normalizeTitleLine(line);

		if (!normalized) continue;
		if (!stripTitleTail(normalized)) continue;

		candidates.push(normalized);

		if (
			candidates.length >= 2
			|| titleDisplayWidth(candidates[0]) >= 8
		) {
			break;
		}
	}

	let title = candidates.join(" ").replace(/\s+/gu, " ").trim();

	if (!title) {
		const names = Array.isArray(opts?.attachmentNames)
			? opts.attachmentNames
			: [];

		for (const name of names) {
			if (typeof name !== "string") continue;

			const basename = name
				.replace(/\\/g, "/")
				.split("/")
				.pop()
				?.trim();

			if (!basename || basename === "." || basename === "..") {
				continue;
			}

			title = redactTitleSecrets(
				cleanTitleControls(basename)
					.replace(/\s+/gu, " ")
					.trim()
			);

			if (title) break;
		}
	}

	if (!title) return { title: null };

	title = truncateTitle(redactTitleSecrets(title));

	return { title: title || null };
}

function titleEntityKey(entityType, entityId) {
	return JSON.stringify([entityType, entityId]);
}

function normalizeTitleEntity(entityType, entityId) {
	const type = typeof entityType === "string"
		? entityType.trim()
		: "";

	const id = typeof entityId === "string"
		? entityId.trim()
		: "";

	if (!type || !id) return null;

	return {
		entityType: type,
		entityId: id,
		key: titleEntityKey(type, id)
	};
}

function titleGetDatabaseState(db) {
	let state = titleDatabaseStates.get(db);

	if (!state) {
		state = {
			schemaConnection: null,
			memory: new Map(),
			observers: new Set(),
			lastTimestamp: 0
		};

		titleDatabaseStates.set(db, state);
	}

	return state;
}

function titleNextTimestamp(state) {
	const now = Date.now();

	state.lastTimestamp = Math.max(
		now,
		state.lastTimestamp + 1
	);

	return state.lastTimestamp;
}

function titleGetStorage(db, state) {
	const sqlite = db?.db;

	if (
		!sqlite
		|| typeof sqlite.exec !== "function"
		|| typeof sqlite.prepare !== "function"
	) {
		return state.memory;
	}

	if (state.schemaConnection !== sqlite) {
		for (const statement of TITLE_META_SCHEMA) {
			sqlite.exec(statement);
		}

		state.schemaConnection = sqlite;
	}

	return sqlite;
}

function titleTransaction(db, state, entity, fn) {
	const storage = titleGetStorage(db, state);

	if (storage instanceof Map) {
		const previous = storage.get(entity.key);

		try {
			return fn(storage);
		} catch (error) {
			if (previous) {
				storage.set(entity.key, previous);
			} else {
				storage.delete(entity.key);
			}

			throw error;
		}
	}

	let begun = false;

	try {
		storage.exec("BEGIN IMMEDIATE");
		begun = true;

		const result = fn(storage);

		storage.exec("COMMIT");
		begun = false;

		return result;
	} catch (error) {
		if (begun) {
			try {
				storage.exec("ROLLBACK");
			} catch {
				// 不用回滚异常覆盖原始异常。
			}
		}

		throw error;
	}
}

function titleReadMeta(storage, entity) {
	if (storage instanceof Map) {
		const current = storage.get(entity.key);

		return current ? { ...current } : null;
	}

	const row = storage.prepare(`
		SELECT
			entity_type AS entityType,
			entity_id AS entityId,
			source,
			attempts,
			updated_at AS updatedAt
		FROM title_meta
		WHERE entity_type = ?
			AND entity_id = ?
	`).get(entity.entityType, entity.entityId);

	return row ? {
		entityType: row.entityType,
		entityId: row.entityId,
		source: row.source,
		attempts: Number(row.attempts),
		updatedAt: Number(row.updatedAt)
	} : null;
}

function titleInsertMeta(storage, entity, source, updatedAt) {
	if (storage instanceof Map) {
		if (storage.has(entity.key)) return false;

		storage.set(entity.key, {
			entityType: entity.entityType,
			entityId: entity.entityId,
			source,
			attempts: 0,
			updatedAt
		});

		return true;
	}

	const result = storage.prepare(`
		INSERT INTO title_meta (
			entity_type,
			entity_id,
			source,
			attempts,
			updated_at
		)
		VALUES (?, ?, ?, 0, ?)
		ON CONFLICT(entity_type, entity_id) DO NOTHING
	`).run(
		entity.entityType,
		entity.entityId,
		source,
		updatedAt
	);

	return Number(result.changes) === 1;
}

function titleSetUserMeta(storage, entity, updatedAt) {
	if (storage instanceof Map) {
		const current = storage.get(entity.key);

		storage.set(entity.key, {
			entityType: entity.entityType,
			entityId: entity.entityId,
			source: "user",
			attempts: current?.attempts ?? 0,
			updatedAt
		});

		return;
	}

	storage.prepare(`
		INSERT INTO title_meta (
			entity_type,
			entity_id,
			source,
			attempts,
			updated_at
		)
		VALUES (?, ?, 'user', 0, ?)
		ON CONFLICT(entity_type, entity_id) DO UPDATE SET
			source = 'user',
			updated_at = excluded.updated_at
	`).run(
		entity.entityType,
		entity.entityId,
		updatedAt
	);
}

function titleIncrementAttempts(storage, entity, updatedAt) {
	if (storage instanceof Map) {
		const current = storage.get(entity.key);

		if (
			!current
			|| current.source !== "placeholder"
			|| current.attempts >= TITLE_MAX_ATTEMPTS
		) {
			return false;
		}

		storage.set(entity.key, {
			...current,
			attempts: current.attempts + 1,
			updatedAt
		});

		return true;
	}

	const result = storage.prepare(`
		UPDATE title_meta
		SET attempts = attempts + 1,
			updated_at = ?
		WHERE entity_type = ?
			AND entity_id = ?
			AND source = 'placeholder'
			AND attempts < ?
	`).run(
		updatedAt,
		entity.entityType,
		entity.entityId,
		TITLE_MAX_ATTEMPTS
	);

	return Number(result.changes) === 1;
}

function titlePromoteAuto(storage, entity, updatedAt) {
	if (storage instanceof Map) {
		const current = storage.get(entity.key);

		if (
			!current
			|| current.source !== "placeholder"
			|| current.attempts >= TITLE_MAX_ATTEMPTS
		) {
			return false;
		}

		storage.set(entity.key, {
			...current,
			source: "auto",
			updatedAt
		});

		return true;
	}

	const result = storage.prepare(`
		UPDATE title_meta
		SET source = 'auto',
			updated_at = ?
		WHERE entity_type = ?
			AND entity_id = ?
			AND source = 'placeholder'
			AND attempts < ?
	`).run(
		updatedAt,
		entity.entityType,
		entity.entityId,
		TITLE_MAX_ATTEMPTS
	);

	return Number(result.changes) === 1;
}

function titleWriteConversation(db, entityId, title) {
	const result = db.updateConversation(entityId, { title });

	if (result === false || result === null) {
		throw new Error("P621_TITLE_WRITE_FAILED");
	}

	const saved = db.getConversation(entityId);

	if (!saved || saved.title !== title) {
		throw new Error("P621_TITLE_WRITE_NOT_CONFIRMED");
	}
}

function titleNotify(state, localListener, event) {
	const listeners = new Set(state.observers);

	if (typeof localListener === "function") {
		listeners.add(localListener);
	}

	for (const listener of listeners) {
		try {
			const result = listener({ ...event });

			if (result && typeof result.then === "function") {
				Promise.resolve(result).catch(() => {});
			}
		} catch {
			// 事务已经提交，通知失败不能改变发送结果。
		}
	}
}

function createTitleService(db, opts = {}) {
	if (
		!db
		|| (typeof db !== "object" && typeof db !== "function")
	) {
		throw new TypeError("createTitleService requires a database instance");
	}

	const state = titleGetDatabaseState(db);
	const localListener = opts?.onTitleChanged;

	function registerPlaceholder(entityType, entityId) {
		const entity = normalizeTitleEntity(entityType, entityId);

		if (!entity) return null;

		try {
			return titleTransaction(db, state, entity, (storage) => {
				titleInsertMeta(
					storage,
					entity,
					"placeholder",
					titleNextTimestamp(state)
				);

				return titleReadMeta(storage, entity);
			});
		} catch {
			return null;
		}
	}

	function getMeta(entityType, entityId) {
		const entity = normalizeTitleEntity(entityType, entityId);

		if (!entity) return null;

		try {
			return titleReadMeta(
				titleGetStorage(db, state),
				entity
			);
		} catch {
			return null;
		}
	}

	function onUserMessage(
		entityType,
		entityId,
		text,
		msgIndex,
		messageOpts = {}
	) {
		try {
			const entity = normalizeTitleEntity(entityType, entityId);

			if (!entity) {
				return { changed: false, reason: "invalid-entity" };
			}

			if (!Number.isSafeInteger(msgIndex) || msgIndex < 0) {
				return { changed: false, reason: "invalid-message-index" };
			}

			if (
				typeof db.getConversation !== "function"
				|| typeof db.updateConversation !== "function"
			) {
				return { changed: false, reason: "database-unavailable" };
			}

			const result = titleTransaction(
				db,
				state,
				entity,
				(storage) => {
					let meta = titleReadMeta(storage, entity);

					if (meta && meta.source !== "placeholder") {
						return {
							changed: false,
							source: meta.source,
							reason: "already-named"
						};
					}

					if (meta && meta.attempts >= TITLE_MAX_ATTEMPTS) {
						return {
							changed: false,
							source: "placeholder",
							attempts: meta.attempts,
							reason: "attempts-exhausted"
						};
					}

					const conversation = db.getConversation(entity.entityId);

					if (!conversation) {
						return { changed: false, reason: "not-found" };
					}

					if (!isPlaceholderTitle(conversation.title)) {
						titleSetUserMeta(
							storage,
							entity,
							titleNextTimestamp(state)
						);

						return {
							changed: false,
							source: "user",
							reason: "existing-title"
						};
					}

					if (!meta) {
						if (msgIndex !== 0) {
							return {
								changed: false,
								reason: "legacy-conversation"
							};
						}

						titleInsertMeta(
							storage,
							entity,
							"placeholder",
							titleNextTimestamp(state)
						);

						meta = titleReadMeta(storage, entity);
					}

					if (!meta || meta.source !== "placeholder") {
						return {
							changed: false,
							source: meta?.source,
							reason: "source-changed"
						};
					}

					const derived = deriveTitle(text, messageOpts);

					if (!derived.title || isPlaceholderTitle(derived.title)) {
						titleIncrementAttempts(
							storage,
							entity,
							titleNextTimestamp(state)
						);

						const updated = titleReadMeta(storage, entity);

						return {
							changed: false,
							source: updated?.source ?? "placeholder",
							attempts: updated?.attempts ?? meta.attempts,
							reason: "derive-empty"
						};
					}

					const won = titlePromoteAuto(
						storage,
						entity,
						titleNextTimestamp(state)
					);

					if (!won) {
						return {
							changed: false,
							reason: "conditional-update-missed"
						};
					}

					titleWriteConversation(
						db,
						entity.entityId,
						derived.title
					);

					return {
						changed: true,
						title: derived.title,
						source: "auto"
					};
				}
			);

			if (result.changed) {
				titleNotify(state, localListener, {
					entityType: entity.entityType,
					entityId: entity.entityId,
					title: result.title,
					source: result.source
				});
			}

			return result;
		} catch {
			return {
				changed: false,
				reason: "title-service-error"
			};
		}
	}

	function markUserRenamed(entityType, entityId, title) {
		const entity = normalizeTitleEntity(entityType, entityId);

		if (!entity) {
			return { changed: false, reason: "invalid-entity" };
		}

		const normalized = typeof title === "string"
			? cleanTitleControls(title)
				.replace(/\s+/gu, " ")
				.trim()
			: "";

		if (!normalized) {
			return { changed: false, reason: "empty-title" };
		}

		try {
			const result = titleTransaction(
				db,
				state,
				entity,
				(storage) => {
					const conversation = db.getConversation(entity.entityId);

					if (!conversation) {
						return { changed: false, reason: "not-found" };
					}

					titleSetUserMeta(
						storage,
						entity,
						titleNextTimestamp(state)
					);

					titleWriteConversation(
						db,
						entity.entityId,
						normalized
					);

					return {
						changed: true,
						title: normalized,
						source: "user"
					};
				}
			);

			if (result.changed) {
				titleNotify(state, localListener, {
					entityType: entity.entityType,
					entityId: entity.entityId,
					title: result.title,
					source: "user"
				});
			}

			return result;
		} catch {
			return {
				changed: false,
				reason: "title-service-error"
			};
		}
	}

	function recent() {
		try {
			const storage = titleGetStorage(db, state);

			const rows = storage instanceof Map
				? Array.from(storage.values())
					.sort((a, b) => b.updatedAt - a.updatedAt)
					.slice(0, 10)
				: storage.prepare(`
					SELECT
						entity_type AS entityType,
						entity_id AS entityId,
						source,
						attempts,
						updated_at AS updatedAt
					FROM title_meta
					ORDER BY updated_at DESC, rowid DESC
					LIMIT 10
				`).all();

			const result = [];

			for (const row of rows) {
				try {
					const conversation = db.getConversation(row.entityId);

					if (!conversation) continue;

					result.push({
						entityId: row.entityId,
						title: truncateTitle(
							redactTitleSecrets(
								replaceTitleUrls(
									cleanTitleControls(conversation.title)
										.replace(/\s+/gu, " ")
										.trim()
								)
							)
						),
						source: row.source
					});
				} catch {
					// 单条失效记录不影响诊断列表。
				}
			}

			return result;
		} catch {
			return [];
		}
	}

	const service = {
		registerPlaceholder,
		onUserMessage,
		markUserRenamed,
		getMeta,
		recent
	};

	// IPC 内部订阅接缝。非枚举，保持 C.1 公开方法集合不变。
	Object.defineProperty(service, "subscribeTitleChanged", {
		enumerable: false,
		value(listener) {
			if (typeof listener !== "function") {
				return () => {};
			}

			state.observers.add(listener);

			return () => {
				state.observers.delete(listener);
			};
		}
	});

	return service;
}

module.exports = {
	deriveTitle,
	createTitleService,
	isPlaceholderTitle,
	PLACEHOLDER_TITLES
};
