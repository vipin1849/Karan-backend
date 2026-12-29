
'use strict';

const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

const {
  settings: seedSettings,
  products: seedProducts,
  demoUsers
} = require('./seedData');

const { TABLE_DDL, COLUMN_DEFS } = require('./schema');

const DB_NAME = process.env.DB_NAME || 'karan_royal_b2b';

const caPath = path.resolve(
  __dirname,
  '..',
  process.env.DB_SSL_CA || 'certs/tidb-ca.pem'
);

if (process.env.DB_SSL !== 'false' && !fs.existsSync(caPath)) {
  throw new Error(`TiDB CA certificate not found: ${caPath}`);
}

const dbConfig = {
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 4000),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  decimalNumbers: true,
  ssl: process.env.DB_SSL === 'false'
    ? undefined
    : {
        ca: fs.readFileSync(caPath),
        rejectUnauthorized: true
      }
};

let pool = null;

async function initDb() {
  let lastErr;

  // Connect directly to the existing TiDB database.
  // TiDB Cloud requires SSL and does not need CREATE DATABASE here.
  for (let attempt = 1; attempt <= 10; attempt++) {
    let connection;

    try {
      connection = await mysql.createConnection({
        host: dbConfig.host,
        port: dbConfig.port,
        user: dbConfig.user,
        password: dbConfig.password,
        database: DB_NAME,
        ssl: dbConfig.ssl
      });

      await connection.query('SELECT 1');
      await connection.end();
      connection = null;

      console.log('[db] TiDB connection successful');

      lastErr = null;
      break;
    } catch (err) {
      if (connection) {
        await connection.end().catch(() => {});
      }

      lastErr = err;

      console.log(
        `[db] waiting for TiDB (${attempt}/10): ${err.code || 'ERROR'} - ${err.message}`
      );

      if (attempt < 10) {
        await new Promise(resolve => setTimeout(resolve, 2000));
      }
    }
  }

  if (lastErr) {
    throw lastErr;
  }

  pool = mysql.createPool({
    ...dbConfig,
    database: DB_NAME
  });

  // Create missing tables.
  for (const ddl of TABLE_DDL) {
    await pool.query(ddl);
  }

  // Auto-migrate missing columns.
  for (const [table, cols] of Object.entries(COLUMN_DEFS)) {
    const [existing] = await pool.query(
      `SELECT COLUMN_NAME
       FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?`,
      [DB_NAME, table]
    );

    const have = new Set(existing.map(row => row.COLUMN_NAME));

    for (const [col, def] of Object.entries(cols)) {
      if (!have.has(col)) {
        await pool.query(
          `ALTER TABLE \`${table}\` ADD COLUMN \`${col}\` ${def}`
        );

        console.log(`[db] migrated: added ${table}.${col}`);
      }
    }
  }

  await seed();

  const [[{ c }]] = await pool.query(
    'SELECT COUNT(*) AS c FROM products'
  );

  console.log(`[db] ready: database=${DB_NAME} products=${c}`);

  return pool;
}

async function seed() {
  // Settings: insert missing keys only.
  for (const [k, v] of Object.entries(seedSettings)) {
    await pool.query(
      'INSERT IGNORE INTO settings (`k`, `v`) VALUES (?, ?)',
      [k, String(v)]
    );
  }

  // Remove obsolete settings.
  await pool.query(
    "DELETE FROM settings WHERE `k` IN ('min_order_bulk_2kg', 'min_order_bulk_3kg')"
  );

  await pool.query(
    "UPDATE settings SET `v` = '30' WHERE `k` = 'history_auto_delete_days' AND `v` = '5'"
  );

  // Demo users.
  for (const u of demoUsers) {
    await pool.query(
      `INSERT IGNORE INTO users
       (name, email, mobile, password_hash, role, shop_name, address, area, city, pincode)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        u.name,
        u.email,
        u.mobile,
        u.password_hash,
        u.role,
        u.shop_name || null,
        u.address || null,
        u.area || null,
        u.city || null,
        u.pincode || null
      ]
    );

    if (u.role === 'delivery') {
      const [rows] = await pool.query(
        'SELECT id FROM users WHERE email = ?',
        [u.email]
      );

      if (rows.length) {
        await pool.query(
          `INSERT IGNORE INTO delivery_partners
           (user_id, vehicle_number, is_on_duty)
           VALUES (?, ?, 1)`,
          [rows[0].id, u.vehicle_number || null]
        );
      }
    }
  }

  // Seed products without overwriting existing owner changes.
  const [[{ c }]] = await pool.query(
    'SELECT COUNT(*) AS c FROM products'
  );

  const values = seedProducts.map(p => [
    p.name,
    p.category,
    p.pack_size,
    p.pack_weight_kg,
    p.price,
    p.mrp,
    p.unit,
    p.image_url,
    p.description,
    p.is_active,
    p.stock
  ]);

  if (values.length) {
    const [result] = await pool.query(
      `INSERT IGNORE INTO products
       (name, category, pack_size, pack_weight_kg, price, mrp,
        unit, image_url, description, is_active, stock)
       VALUES ?`,
      [values]
    );

    if (result.affectedRows) {
      console.log(
        `[db] seeded ${result.affectedRows} products (${seedProducts.length} in catalogue)`
      );
    }
  }

  // Backfill missing product images on existing databases.
  if (c > 0) {
    const seen = new Set();

    for (const p of seedProducts) {
      if (seen.has(p.name)) continue;

      seen.add(p.name);

      await pool.query(
        `UPDATE products
         SET image_url = ?
         WHERE name = ?
         AND (image_url IS NULL OR image_url = '')`,
        [p.image_url, p.name]
      );
    }
  }
}

function query(sql, params) {
  if (!pool) {
    throw new Error('Database not initialised - call initDb() first');
  }

  return pool.query(sql, params);
}

async function getSettings() {
  const [rows] = await query('SELECT `k`, `v` FROM settings');

  const out = { ...seedSettings };

  for (const r of rows) {
    out[r.k] = r.v;
  }

  delete out.min_order_bulk_2kg;
  delete out.min_order_bulk_3kg;

  return out;
}

const NUMERIC_SETTING_KEYS = new Set([
  'start_year',
  'payment_cash_enabled',
  'payment_upi_enabled',
  'payment_online_enabled',
  'min_order_amount',
  'shop_min_order_amount',
  'dealer_min_order_amount',
  'dealer_max_order_amount',
  'upi_discount_percent',
  'history_auto_delete_days',
  'delivery_fee',
  'godown_latitude',
  'godown_longitude'
]);

function typedSettings(raw) {
  const out = { ...raw };

  for (const k of NUMERIC_SETTING_KEYS) {
    if (
      out[k] !== undefined &&
      out[k] !== null &&
      !Number.isNaN(Number(out[k]))
    ) {
      out[k] = Number(out[k]);
    }
  }

  out.payment_cash = Number(raw.payment_cash_enabled) === 1;
  out.payment_upi = Number(raw.payment_upi_enabled) === 1;
  out.payment_online = Number(raw.payment_online_enabled) === 1;

  return out;
}

module.exports = {
  initDb,
  query,
  getSettings,
  typedSettings,
  TABLE_DDL,
  DB_NAME
};
