"use strict";

const fs = require("node:fs");
const path = require("node:path");

function listSchemas() {
  const files = fs.readdirSync(__dirname, {
    withFileTypes: true
  });

  return files
    .filter(entry =>
      entry.isFile() &&
      entry.name !== "index.js" &&
      entry.name.endsWith(".js")
    )
    .map(entry => entry.name)
    .sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
}

function validateSchema(schema, filename) {
  if (!schema || typeof schema !== "object") {
    throw new TypeError("无效的 P621 schema：" + filename);
  }

  if (
    typeof schema.id !== "string" ||
    !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(schema.id)
  ) {
    throw new TypeError("无效的 P621 schema id：" + filename);
  }

  if (
    !Array.isArray(schema.sql) ||
    !schema.sql.length ||
    schema.sql.some(statement =>
      typeof statement !== "string" ||
      !statement.trim()
    )
  ) {
    throw new TypeError("无效的 P621 schema SQL：" + filename);
  }
}

function applyP621Schemas(sqlite) {
  if (
    !sqlite ||
    typeof sqlite.exec !== "function"
  ) {
    throw new TypeError(
      "applyP621Schemas 需要 node:sqlite DatabaseSync"
    );
  }

  const schemas = [];
  const ids = new Set();

  for (const filename of listSchemas()) {
    const schema = require(path.join(__dirname, filename));

    validateSchema(schema, filename);

    if (ids.has(schema.id)) {
      throw new Error(
        "P621 schema id 重复：" + schema.id
      );
    }

    ids.add(schema.id);
    schemas.push(schema);
  }

  const applied = [];

  for (let index = 0; index < schemas.length; index += 1) {
    const schema = schemas[index];

    const savepoint = "p621_schema_" + index;

    sqlite.exec("SAVEPOINT " + savepoint);

    try {
      for (const statement of schema.sql) {
        sqlite.exec(statement);
      }

      sqlite.exec("RELEASE SAVEPOINT " + savepoint);
      applied.push(schema.id);
    } catch (error) {
      try {
        sqlite.exec("ROLLBACK TO SAVEPOINT " + savepoint);
      } finally {
        sqlite.exec("RELEASE SAVEPOINT " + savepoint);
      }

      throw error;
    }
  }

  return applied;
}

module.exports = {
  applyP621Schemas
};
