"use strict";

function getDb() {
  const db = Exports.get("mysql", "db");
  if (!db) throw new Error("[dh-mysql] mysql export 'db' unavailable");
  return db;
}

async function query(sql, params) {
  return getDb().query(sql, params || []);
}

async function scalar(sql, params) {
  const row = await getDb().queryOne(sql, params || []);
  if (!row || typeof row !== "object") return null;
  const keys = Object.keys(row);
  return keys.length ? row[keys[0]] : null;
}

async function update(sql, params) {
  const res = await getDb().insert(sql, params || []);
  return Number(res && res.affectedRows) || 0;
}

async function transaction(fn) {
  return getDb().transaction(async (conn) => {
    const tx = {
      query: async (sql, params) => {
        const [rows] = await conn.execute(sql, params || []);
        return rows;
      },
      scalar: async (sql, params) => {
        const [rows] = await conn.execute(sql, params || []);
        if (!Array.isArray(rows) || !rows.length) return null;
        const keys = Object.keys(rows[0]);
        return keys.length ? rows[0][keys[0]] : null;
      },
      update: async (sql, params) => {
        const [res] = await conn.execute(sql, params || []);
        return Number(res && res.affectedRows) || 0;
      },
    };
    return fn(tx);
  });
}

async function migrate(owner, migrations) {
  if (!Array.isArray(migrations) || !migrations.length) return;
  const db = getDb();
  await db.ensureTables([
    "CREATE TABLE IF NOT EXISTS dh_migrations (" +
    "owner VARCHAR(64) NOT NULL, " +
    "version INT NOT NULL, " +
    "name VARCHAR(128) NOT NULL, " +
    "applied_at DATETIME NOT NULL, " +
    "PRIMARY KEY (owner, version)" +
    ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
    "CREATE TABLE IF NOT EXISTS dh_characters (" +
    "id BIGINT UNSIGNED NOT NULL PRIMARY KEY" +
    ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  ]);
  const migrationOwner = `dh:${String(owner)}`;
  for (const mig of migrations) {
    if (!mig || !Array.isArray(mig.statements)) continue;
    const exists = await scalar(
      "SELECT 1 FROM dh_migrations WHERE owner = ? AND version = ?",
      [migrationOwner, Number(mig.version) || 0]
    );
    if (exists !== null) continue;
    await db.ensureTables(mig.statements);
    await update(
      "INSERT IGNORE INTO dh_migrations (owner, version, name, applied_at) VALUES (?, ?, ?, UTC_TIMESTAMP())",
      [migrationOwner, Number(mig.version) || 0, String(mig.name || "")]
    );
  }
}

Exports.register("migrate", migrate);
Exports.register("query", query);
Exports.register("scalar", scalar);
Exports.register("update", update);
Exports.register("transaction", transaction);
