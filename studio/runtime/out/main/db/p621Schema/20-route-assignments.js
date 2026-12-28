"use strict";

module.exports = {
  id: "20-route-assignments",

  sql: [
    `
    CREATE TABLE IF NOT EXISTS route_assignments (
      project_id TEXT NOT NULL,
      model_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      key_ref TEXT NOT NULL,
      protocol TEXT NOT NULL,
      base_url_host TEXT NOT NULL,
      unit_cost TEXT NOT NULL,
      source TEXT NOT NULL,
      reason_json TEXT NOT NULL,
      decided_at INTEGER NOT NULL,
      PRIMARY KEY (project_id, model_id)
    )
    `,
    `
    CREATE INDEX IF NOT EXISTS
      idx_route_assignments_channel
    ON route_assignments (channel_id)
    `
  ]
};
