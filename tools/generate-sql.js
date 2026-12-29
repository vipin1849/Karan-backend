'use strict';
/**
 * Generates mysql/complete.sql from src/schema.js + src/seedData.js so the
 * runnable SQL file always matches the backend auto-migrate seed exactly.
 * Usage: node tools/generate-sql.js
 */
const fs = require('fs');
const path = require('path');
const { TABLE_DDL, COLUMN_DEFS } = require('../src/schema');
const { settings, products, demoUsers } = require('../src/seedData');

const esc = (v) => {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return String(v);
  return `'${String(v).replace(/\\/g, '\\\\').replace(/'/g, "''")}'`;
};

const lines = [];
lines.push('-- =====================================================================');
lines.push('-- Karan Royal Foods Private Limited - B2B (Wholesale) Database');
lines.push('-- Village Utrawali, Aurangabad Road / Anupshahar Road, District Bulandshahr');
lines.push('-- Owner: Vipin Kumar | Phone: 8057905851 | UPI: 8057905851@ptyes');
lines.push('--');
lines.push('-- SINGLE RUNNABLE FILE: paste the whole file into MySQL Workbench and');
lines.push('-- run it, or:  mysql -u root -p < complete.sql');
lines.push('-- It creates database karan_royal_b2b, all tables, company settings,');
lines.push(`-- ${products.length} wholesale products and the 3 demo users.`);
lines.push('-- Safe to re-run on a fresh OR an older database: tables use');
lines.push('-- IF NOT EXISTS, missing columns are added only when absent, and');
lines.push('-- seeds use INSERT IGNORE (existing orders/users/settings edits');
lines.push('-- are NOT deleted). Minimum order is Rs.500 for ALL products.');
lines.push('-- Delivered/cancelled orders leave the client history after 30 days.');
lines.push('--');
lines.push('-- Demo logins (change passwords before going live):');
lines.push('--   Owner:    owner@karanroyal.in / Owner@123');
lines.push('--   Client:   client@gmail.com    / Client@123   (Gupta Kirana Store)');
lines.push('--   Delivery: delivery@gmail.com  / Delivery@123');
lines.push('-- =====================================================================');
lines.push('');
lines.push('CREATE DATABASE IF NOT EXISTS karan_royal_b2b CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;');
lines.push('USE karan_royal_b2b;');
lines.push('');
lines.push('-- ---------------------------------------------------------------------');
lines.push('-- Tables');
lines.push('-- ---------------------------------------------------------------------');
for (const ddl of TABLE_DDL) {
  lines.push(ddl.trim() + ';');
  lines.push('');
}

lines.push('-- ---------------------------------------------------------------------');
lines.push('-- Upgrade older databases: add any missing columns (no data deleted)');
lines.push('-- ---------------------------------------------------------------------');
for (const [table, cols] of Object.entries(COLUMN_DEFS)) {
  for (const [col, def] of Object.entries(cols)) {
    const alter = `ALTER TABLE \`${table}\` ADD COLUMN \`${col}\` ${def}`;
    lines.push(
      `SET @ddl = IF((SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS `
      + `WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '${table}' AND COLUMN_NAME = '${col}') = 0, `
      + `${esc(alter)}, 'SELECT 1');`
    );
    lines.push('PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;');
  }
}
lines.push('');

lines.push('-- ---------------------------------------------------------------------');
lines.push('-- Company settings');
lines.push('-- ---------------------------------------------------------------------');
lines.push('INSERT IGNORE INTO settings (`k`, `v`) VALUES');
lines.push(Object.entries(settings).map(([k, v]) => `  (${esc(k)}, ${esc(v)})`).join(',\n') + ';');
lines.push('-- Remove the old bulk-pack minimums; upgrade the old 5-day history default.');
lines.push("DELETE FROM settings WHERE `k` IN ('min_order_bulk_2kg', 'min_order_bulk_3kg');");
lines.push("UPDATE settings SET `v` = '30' WHERE `k` = 'history_auto_delete_days' AND `v` = '5';");
lines.push('');

lines.push('-- ---------------------------------------------------------------------');
lines.push(`-- Wholesale products (${products.length})`);
lines.push('-- ---------------------------------------------------------------------');
lines.push(`INSERT IGNORE INTO products
  (name, category, pack_size, pack_weight_kg, price, mrp, unit, image_url, description, is_active, stock)
VALUES`);
lines.push(products.map((p) => '  (' + [
  esc(p.name), esc(p.category), esc(p.pack_size), esc(p.pack_weight_kg),
  esc(p.price), esc(p.mrp), esc(p.unit), esc(p.image_url),
  esc(p.description), esc(p.is_active), esc(p.stock),
].join(', ') + ')').join(',\n') + ';');
lines.push('');
lines.push('-- Backfill product images on older databases (only where empty, so');
lines.push('-- an owner-set custom image is never overwritten).');
const seenNames = new Set();
for (const p of products) {
  if (seenNames.has(p.name)) continue;
  seenNames.add(p.name);
  lines.push(
    `UPDATE products SET image_url = ${esc(p.image_url)} WHERE name = ${esc(p.name)} `
    + "AND (image_url IS NULL OR image_url = '');"
  );
}
lines.push('');

lines.push('-- ---------------------------------------------------------------------');
lines.push('-- Demo users (bcrypt password hashes match the passwords listed above)');
lines.push('-- ---------------------------------------------------------------------');
lines.push(`INSERT IGNORE INTO users
  (name, email, mobile, password_hash, role, shop_name, address, area, city, pincode)
VALUES`);
lines.push(demoUsers.map((u) => '  (' + [
  esc(u.name), esc(u.email), esc(u.mobile), esc(u.password_hash), esc(u.role),
  esc(u.shop_name || null), esc(u.address), esc(u.area), esc(u.city), esc(u.pincode),
].join(', ') + ')').join(',\n') + ';');
lines.push('');
lines.push('-- Delivery partner row for the demo delivery user');
lines.push(`INSERT IGNORE INTO delivery_partners (user_id, vehicle_number, is_on_duty)
SELECT id, 'UP13-AB-1234', 1 FROM users WHERE email = 'delivery@gmail.com';`);
lines.push('');

lines.push('-- ---------------------------------------------------------------------');
lines.push('-- Verification counts (check these after running the file)');
lines.push('-- ---------------------------------------------------------------------');
lines.push(`SELECT 'products' AS item, COUNT(*) AS count FROM products
UNION ALL SELECT 'active_products', COUNT(*) FROM products WHERE is_active = 1
UNION ALL SELECT 'users', COUNT(*) FROM users
UNION ALL SELECT 'clients', COUNT(*) FROM users WHERE role = 'client'
UNION ALL SELECT 'owners', COUNT(*) FROM users WHERE role = 'owner'
UNION ALL SELECT 'delivery_users', COUNT(*) FROM users WHERE role = 'delivery'
UNION ALL SELECT 'delivery_partners', COUNT(*) FROM delivery_partners
UNION ALL SELECT 'settings', COUNT(*) FROM settings
UNION ALL SELECT 'orders', COUNT(*) FROM orders
UNION ALL SELECT 'addresses', COUNT(*) FROM addresses
UNION ALL SELECT 'cart_items', COUNT(*) FROM cart_items
UNION ALL SELECT 'order_status_history', COUNT(*) FROM order_status_history
UNION ALL SELECT 'sessions', COUNT(*) FROM sessions;`);
lines.push('');
lines.push('SELECT category, COUNT(*) AS products FROM products GROUP BY category ORDER BY category;');
lines.push('');
lines.push("SELECT id, name, email, mobile, role, shop_name FROM users ORDER BY id;");
lines.push('');

const out = path.join(__dirname, '..', 'mysql', 'complete.sql');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, lines.join('\n'));
console.log(`Wrote ${out} (${lines.join('\n').length} bytes, ${products.length} products)`);
