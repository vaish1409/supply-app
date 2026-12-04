const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');

// Set STORAGE_DIR=/var/data on hosts with a persistent disk. Without it, keep
// using the project root so local development continues to work as before.
const storageDir = process.env.STORAGE_DIR || path.join(__dirname, '..');
fs.mkdirSync(storageDir, { recursive: true });
const db = new Database(path.join(storageDir, 'data.sqlite'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

db.exec(`
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT DEFAULT '',
  price REAL NOT NULL,
  unit TEXT NOT NULL,
  per_person REAL NOT NULL,
  min_qty REAL NOT NULL DEFAULT 1,
  image_path TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  requisition_no TEXT UNIQUE NOT NULL,
  org_name TEXT,
  contact_name TEXT,
  phone TEXT,
  address TEXT,
  delivery_date TEXT,
  gstin TEXT,
  instructions TEXT,
  payment_method TEXT,
  payment_status TEXT DEFAULT 'pending',
  razorpay_order_id TEXT,
  items_json TEXT NOT NULL,
  total REAL NOT NULL,
  status TEXT DEFAULT 'received',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL
);
`);

// ---- Quote-first ordering: extra order columns, payments ledger, customer accounts ----
function addColumn(table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}
addColumn('orders', 'access_token', 'TEXT');      // secret in the customer's tracking link
addColumn('orders', 'quote_json', 'TEXT');        // the quote the admin sends (lines, GST, delivery, total)
addColumn('orders', 'approved_at', 'TEXT');
addColumn('orders', 'change_request', 'TEXT');    // what the customer asked to change in a quote
addColumn('orders', 'customer_id', 'INTEGER');    // set when the buyer was logged in
addColumn('orders', 'updated_at', 'TEXT');
addColumn('orders', 'phone_verified', 'INTEGER DEFAULT 0'); // 1 when the buyer proved the number with an OTP

db.exec(`
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  kind TEXT NOT NULL DEFAULT 'online',          -- online (Razorpay) | manual (cash/UPI/bank recorded by admin)
  purpose TEXT NOT NULL DEFAULT 'full',         -- full | advance | balance
  amount REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'created',       -- created | paid | failed
  razorpay_order_id TEXT UNIQUE,
  razorpay_payment_id TEXT,
  note TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  paid_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_payments_order ON payments(order_id);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT UNIQUE NOT NULL,
  email TEXT DEFAULT '',
  org_name TEXT DEFAULT '',
  gstin TEXT DEFAULT '',
  address TEXT DEFAULT '',
  password_hash TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS otps (
  id TEXT PRIMARY KEY, phone TEXT NOT NULL, purpose TEXT NOT NULL, code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, verified_at INTEGER, used_at INTEGER, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_otps_phone ON otps(phone, purpose, created_at);
CREATE TABLE IF NOT EXISTS webhook_events (id TEXT PRIMARY KEY, received_at TEXT DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS idx_orders_phone ON orders(phone);
CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id);
`);

addColumn('customers', 'phone_verified_at', 'TEXT');

// Give any order created before this update its own tracking secret.
{
  const crypto = require('crypto');
  const missing = db.prepare('SELECT id FROM orders WHERE access_token IS NULL').all();
  const set = db.prepare('UPDATE orders SET access_token = ? WHERE id = ?');
  missing.forEach((r) => set.run(crypto.randomBytes(16).toString('hex'), r.id));
}

// Seed a first admin account if none exists yet.
const adminCount = db.prepare('SELECT COUNT(*) AS c FROM admins').get().c;
if (adminCount === 0) {
  const username = process.env.ADMIN_USERNAME || 'admin';
  const password = process.env.ADMIN_PASSWORD || 'admin123';
  const weak = !process.env.ADMIN_PASSWORD || ['admin123', 'change-this-password'].includes(process.env.ADMIN_PASSWORD) || process.env.ADMIN_PASSWORD.length < 8;
  if (process.env.NODE_ENV === 'production' && weak) {
    throw new Error('Set a strong ADMIN_PASSWORD (8+ characters, not the default) before the first start in production.');
  }
  const hash = bcrypt.hashSync(password, 10);
  db.prepare('INSERT INTO admins (username, password_hash) VALUES (?, ?)').run(username, hash);
  console.log(`Created first admin account "${username}". Set ADMIN_USERNAME / ADMIN_PASSWORD in .env before deploying.`);
}

// Seed a starter catalog if empty, so the storefront isn't blank on first run.
const productCount = db.prepare('SELECT COUNT(*) AS c FROM products').get().c;
// Demo items (placeholder prices) are for development only. A production shop starts empty: add real items in the admin console.
if (productCount === 0 && (process.env.NODE_ENV !== 'production' || process.env.SEED_DEMO === 'true')) {
  const insert = db.prepare(`INSERT INTO products (name, category, description, price, unit, per_person, min_qty)
    VALUES (@name, @category, @description, @price, @unit, @per_person, @min_qty)`);
  const starter = [
    { name: 'Rice (Bulk)', category: 'Food', description: 'Standard-grade rice, bulk sacks.', price: 60, unit: 'kg', per_person: 0.25, min_qty: 20 },
    { name: 'Mixed Dal', category: 'Food', description: 'Pulses mix, bulk packaging.', price: 110, unit: 'kg', per_person: 0.06, min_qty: 10 },
    { name: 'Field Cap', category: 'Apparel', description: 'Standard-issue field cap.', price: 180, unit: 'unit', per_person: 1, min_qty: 50 },
    { name: 'Rucksack — 45L', category: 'Gear', description: 'Durable 45L pack, reinforced straps.', price: 2200, unit: 'unit', per_person: 1, min_qty: 10 },
    { name: 'First-Aid Field Kit', category: 'Equipment', description: 'Compact field-ready medical kit.', price: 890, unit: 'kit', per_person: 0.1, min_qty: 5 },
  ];
  const insertMany = db.transaction((rows) => rows.forEach((r) => insert.run(r)));
  insertMany(starter);
  console.log('Seeded starter catalog (5 items). Edit or remove these from the admin panel.');
}

module.exports = db;
