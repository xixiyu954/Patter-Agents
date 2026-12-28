"use strict";

module.exports = {
	id: "30-title-meta",

	sql: [
		`
			CREATE TABLE IF NOT EXISTS title_meta (
				entity_type TEXT NOT NULL,
				entity_id TEXT NOT NULL,
				source TEXT NOT NULL DEFAULT 'placeholder'
					CHECK (source IN ('placeholder', 'auto', 'user')),
				attempts INTEGER NOT NULL DEFAULT 0
					CHECK (attempts >= 0 AND attempts <= 3),
				updated_at INTEGER NOT NULL,
				PRIMARY KEY (entity_type, entity_id)
			)
		`,
		`
			CREATE INDEX IF NOT EXISTS idx_title_meta_updated_at
			ON title_meta (updated_at DESC)
		`
	]
};
