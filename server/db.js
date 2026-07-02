const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');

// Load .env manually (no dotenv dependency required)
const envFile = path.join(__dirname, '../.env');
if (fs.existsSync(envFile)) {
  fs.readFileSync(envFile, 'utf8').split('\n').forEach(line => {
    const t = line.trim();
    if (!t || t.startsWith('#')) return;
    const idx = t.indexOf('=');
    if (idx < 0) return;
    const k = t.slice(0, idx).trim();
    const v = t.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
    if (k && !process.env[k]) process.env[k] = v;
  });
}

const db = new sqlite3.Database(path.join(__dirname, 'database.sqlite'));

// Promise wrappers
const run = (sql, params = []) => new Promise((resolve, reject) => {
  db.run(sql, params, function (err) {
    if (err) reject(err);
    else resolve({ lastID: this.lastID, changes: this.changes });
  });
});

const get = (sql, params = []) => new Promise((resolve, reject) => {
  db.get(sql, params, (err, row) => err ? reject(err) : resolve(row));
});

const all = (sql, params = []) => new Promise((resolve, reject) => {
  db.all(sql, params, (err, rows) => err ? reject(err) : resolve(rows));
});

const exec = (sql) => new Promise((resolve, reject) => {
  db.exec(sql, err => err ? reject(err) : resolve());
});

async function initDB() {
  await exec(`
    CREATE TABLE IF NOT EXISTS inventory (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      quantity REAL NOT NULL DEFAULT 0,
      unit TEXT DEFAULT '個',
      category TEXT DEFAULT 'その他',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS recipes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      servings INTEGER DEFAULT 2,
      calories REAL DEFAULT 0,
      protein REAL DEFAULT 0,
      fat REAL DEFAULT 0,
      carbs REAL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS recipe_ingredients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recipe_id INTEGER NOT NULL,
      item_name TEXT NOT NULL,
      quantity REAL NOT NULL,
      unit TEXT DEFAULT '個'
    );
    CREATE TABLE IF NOT EXISTS meal_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      meal_type TEXT NOT NULL,
      name TEXT NOT NULL,
      calories REAL DEFAULT 0,
      protein REAL DEFAULT 0,
      fat REAL DEFAULT 0,
      carbs REAL DEFAULT 0,
      servings REAL DEFAULT 1,
      recipe_id INTEGER,
      notes TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Migrations: add columns to recipes if missing
  for (const col of [
    'calories REAL DEFAULT 0',
    'protein REAL DEFAULT 0',
    'fat REAL DEFAULT 0',
    'carbs REAL DEFAULT 0',
    "category TEXT DEFAULT 'その他'",
  ]) {
    try { await run(`ALTER TABLE recipes ADD COLUMN ${col}`); } catch (_) {}
  }

  // Seed sample inventory
  const row = await get('SELECT COUNT(*) as c FROM inventory');
  if (row.c === 0) {
    const samples = [
      ['たまご',    6, '個', '肉・魚・卵'],
      ['牛乳',      1, 'L',  '乳製品'],
      ['玉ねぎ',    3, '個', '野菜・果物'],
      ['にんじん',  2, '本', '野菜・果物'],
      ['じゃがいも',4, '個', '野菜・果物'],
      ['醤油',      1, '本', '調味料'],
      ['塩',        1, '袋', '調味料'],
      ['米',        2, 'kg', '穀物・パン'],
    ];
    for (const [name, quantity, unit, category] of samples) {
      await run(
        'INSERT INTO inventory (name, quantity, unit, category) VALUES (?, ?, ?, ?)',
        [name, quantity, unit, category]
      );
    }
  }
}

module.exports = { run, get, all, initDB };
