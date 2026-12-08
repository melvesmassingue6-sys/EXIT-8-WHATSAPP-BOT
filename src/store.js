const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const dir = path.join(__dirname, '..', 'data');
fs.mkdirSync(dir, { recursive: true });
const defaultDbPath = path.join(dir, 'bot.sqlite');
const dbPath = process.env.DB_PATH || defaultDbPath;
const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.exec(`
CREATE TABLE IF NOT EXISTS users (
 id TEXT PRIMARY KEY, wallet INTEGER NOT NULL DEFAULT 0, bank INTEGER NOT NULL DEFAULT 0,
 xp INTEGER NOT NULL DEFAULT 0, level INTEGER NOT NULL DEFAULT 1, job TEXT,
 wins INTEGER NOT NULL DEFAULT 0, losses INTEGER NOT NULL DEFAULT 0,
 registered INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS votes (
 voter TEXT NOT NULL, target TEXT NOT NULL, category TEXT NOT NULL,
 group_id TEXT NOT NULL DEFAULT 'legacy',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(voter, category, group_id)
);
CREATE TABLE IF NOT EXISTS inventory (
 user_id TEXT NOT NULL, item TEXT NOT NULL, qty INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(user_id,item), FOREIGN KEY(user_id) REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS group_activity (
 group_id TEXT NOT NULL,
 user_id TEXT NOT NULL,
 last_seen INTEGER NOT NULL,
 PRIMARY KEY(group_id, user_id)
);

CREATE TABLE IF NOT EXISTS custom_commands (
 name TEXT PRIMARY KEY,
 response TEXT NOT NULL,
 created_by TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS group_settings (
 group_id TEXT PRIMARY KEY,
 rpg_enabled INTEGER NOT NULL DEFAULT 0,
 group_games_enabled INTEGER NOT NULL DEFAULT 0,
 isekai_enabled INTEGER NOT NULL DEFAULT 0,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS user_custom_commands (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 group_id TEXT NOT NULL,
 user_id TEXT NOT NULL,
 name TEXT NOT NULL,
 type TEXT NOT NULL DEFAULT 'text',
 content TEXT NOT NULL,
 is_public INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(group_id, name)
);
CREATE INDEX IF NOT EXISTS idx_user_custom_commands_gu ON user_custom_commands(group_id, user_id);

CREATE TABLE IF NOT EXISTS isekai_characters (
 group_id TEXT NOT NULL,
 user_id TEXT NOT NULL,
 name TEXT NOT NULL,
 class TEXT NOT NULL,
 level INTEGER NOT NULL DEFAULT 1,
 xp INTEGER NOT NULL DEFAULT 0,
 hp INTEGER NOT NULL DEFAULT 100,
 max_hp INTEGER NOT NULL DEFAULT 100,
 mp INTEGER NOT NULL DEFAULT 50,
 max_mp INTEGER NOT NULL DEFAULT 50,
 atk INTEGER NOT NULL DEFAULT 15,
 def INTEGER NOT NULL DEFAULT 10,
 agi INTEGER NOT NULL DEFAULT 10,
 crit REAL NOT NULL DEFAULT 5.0,
 coins INTEGER NOT NULL DEFAULT 100,
 weapon TEXT DEFAULT NULL,
 armor TEXT DEFAULT NULL,
 shield TEXT DEFAULT NULL,
 amulet TEXT DEFAULT NULL,
 missions_completed INTEGER NOT NULL DEFAULT 0,
 battles_won INTEGER NOT NULL DEFAULT 0,
 battles_lost INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(group_id, user_id)
);

CREATE TABLE IF NOT EXISTS isekai_inventory (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 group_id TEXT NOT NULL,
 user_id TEXT NOT NULL,
 item_id TEXT NOT NULL,
 qty INTEGER NOT NULL DEFAULT 1,
 UNIQUE(group_id, user_id, item_id)
);

CREATE TABLE IF NOT EXISTS isekai_market (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 group_id TEXT NOT NULL,
 seller_id TEXT NOT NULL,
 item_id TEXT NOT NULL,
 qty INTEGER NOT NULL DEFAULT 1,
 price INTEGER NOT NULL,
 status TEXT NOT NULL DEFAULT 'active',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS isekai_audit (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 group_id TEXT NOT NULL,
 action TEXT NOT NULL,
 user_id TEXT NOT NULL,
 details TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`);

// Migração: guardar a dificuldade escolhida para o quiz de cada grupo.
const groupSettingColumns = db.prepare('PRAGMA table_info(group_settings)').all().map(column => column.name);
if (!groupSettingColumns.includes('quiz_difficulty')) {
  db.exec("ALTER TABLE group_settings ADD COLUMN quiz_difficulty TEXT NOT NULL DEFAULT 'medio'");
}
if (!groupSettingColumns.includes('isekai_enabled')) {
  db.exec('ALTER TABLE group_settings ADD COLUMN isekai_enabled INTEGER NOT NULL DEFAULT 0');
}

const isekaiCharColumns = db.prepare('PRAGMA table_info(isekai_characters)').all().map(c => c.name);
if (!isekaiCharColumns.includes('weapon_level')) {
  try { db.exec('ALTER TABLE isekai_characters ADD COLUMN weapon_level INTEGER NOT NULL DEFAULT 1'); } catch {}
}
if (!isekaiCharColumns.includes('adventurer_rank')) {
  try { db.exec("ALTER TABLE isekai_characters ADD COLUMN adventurer_rank TEXT NOT NULL DEFAULT 'Aprendiz'"); } catch {}
}
if (!isekaiCharColumns.includes('guild_registered')) {
  try { db.exec('ALTER TABLE isekai_characters ADD COLUMN guild_registered INTEGER NOT NULL DEFAULT 0'); } catch {}
}
if (!isekaiCharColumns.includes('rank_points')) {
  try { db.exec('ALTER TABLE isekai_characters ADD COLUMN rank_points INTEGER NOT NULL DEFAULT 0'); } catch {}
}
if (!isekaiCharColumns.includes('destiny_path')) {
  try { db.exec('ALTER TABLE isekai_characters ADD COLUMN destiny_path TEXT DEFAULT NULL'); } catch {}
}
if (!isekaiCharColumns.includes('hero_villain_rank')) {
  try { db.exec('ALTER TABLE isekai_characters ADD COLUMN hero_villain_rank INTEGER NOT NULL DEFAULT 0'); } catch {}
}
if (!isekaiCharColumns.includes('dungeon_boss_kills')) {
  try { db.exec('ALTER TABLE isekai_characters ADD COLUMN dungeon_boss_kills INTEGER NOT NULL DEFAULT 0'); } catch {}
}
if (!isekaiCharColumns.includes('dungeon_floors_cleared')) {
  try { db.exec('ALTER TABLE isekai_characters ADD COLUMN dungeon_floors_cleared INTEGER NOT NULL DEFAULT 0'); } catch {}
}
if (!isekaiCharColumns.includes('initial_mobs_cleared')) {
  try { db.exec('ALTER TABLE isekai_characters ADD COLUMN initial_mobs_cleared INTEGER NOT NULL DEFAULT 0'); } catch {}
}
for (const col of ['armor_level', 'shield_level', 'helmet_level', 'boots_level', 'ring_level', 'amulet_level']) {
  if (!isekaiCharColumns.includes(col)) {
    try { db.exec(`ALTER TABLE isekai_characters ADD COLUMN ${col} INTEGER NOT NULL DEFAULT 1`); } catch {}
  }
}
for (const col of ['helmet', 'boots', 'ring']) {
  if (!isekaiCharColumns.includes(col)) {
    try { db.exec(`ALTER TABLE isekai_characters ADD COLUMN ${col} TEXT DEFAULT NULL`); } catch {}
  }
}

db.exec(`
CREATE TABLE IF NOT EXISTS user_avatars (
  user_id TEXT PRIMARY KEY,
  file_path TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS isekai_user_avatars (
  group_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  file_path TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (group_id, user_id)
);

CREATE TABLE IF NOT EXISTS isekai_dungeons (
  group_id TEXT NOT NULL,
  dungeon_id TEXT NOT NULL,
  floor INTEGER NOT NULL DEFAULT 1,
  completed INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(group_id, dungeon_id)
);

CREATE TABLE IF NOT EXISTS isekai_solo_dungeons (
  group_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  dungeon_id TEXT NOT NULL,
  floor INTEGER NOT NULL DEFAULT 1,
  completed INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(group_id, user_id, dungeon_id)
);

CREATE TABLE IF NOT EXISTS isekai_infinite_dungeons (
  group_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  highest_floor INTEGER NOT NULL DEFAULT 1,
  current_floor INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(group_id, user_id)
);

CREATE TABLE IF NOT EXISTS bank_treasury (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  balance INTEGER NOT NULL DEFAULT 50000000,
  total_lent INTEGER NOT NULL DEFAULT 0,
  total_interest_earned INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS user_loans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  principal INTEGER NOT NULL,
  interest_rate REAL NOT NULL DEFAULT 0.10,
  total_due INTEGER NOT NULL,
  amount_paid INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  paid_at TEXT
);

CREATE TABLE IF NOT EXISTS user_properties (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  property_id TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 1,
  last_collected_at INTEGER NOT NULL,
  UNIQUE(user_id, property_id)
);

CREATE TABLE IF NOT EXISTS economic_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  operation_type TEXT NOT NULL,
  amount INTEGER NOT NULL,
  wallet_balance INTEGER NOT NULL DEFAULT 0,
  bank_balance INTEGER NOT NULL DEFAULT 0,
  details TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS group_command_stats (
  group_id TEXT NOT NULL,
  command TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY(group_id, command)
);

CREATE TABLE IF NOT EXISTS bot_operation_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bot_allowed_chats (
  chat_id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  added_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS bot_blocked_chats (
  chat_id TEXT PRIMARY KEY,
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`);

db.prepare('INSERT OR IGNORE INTO bank_treasury (id, balance) VALUES (1, 50000000)').run();

// Migração compatível com bases de dados existentes.
const userColumns = db.prepare('PRAGMA table_info(users)').all().map(column => column.name);
if (!userColumns.includes('registered')) {
  db.exec('ALTER TABLE users ADD COLUMN registered INTEGER NOT NULL DEFAULT 0');
}

// Migração dos votos antigos: preserva os registos sem lhes inventar um grupo.
const voteColumns = db.prepare('PRAGMA table_info(votes)').all().map(column => column.name);
if (!voteColumns.includes('group_id')) {
  const migrateVotes = db.transaction(() => {
    db.exec(`
      ALTER TABLE votes RENAME TO votes_before_group_scope;
      CREATE TABLE votes (
        voter TEXT NOT NULL,
        target TEXT NOT NULL,
        category TEXT NOT NULL,
        group_id TEXT NOT NULL DEFAULT 'legacy',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY(voter, category, group_id)
      );
      INSERT INTO votes(voter, target, category, group_id, created_at)
      SELECT voter, target, category, 'legacy', created_at
      FROM votes_before_group_scope;
      DROP TABLE votes_before_group_scope;
    `);
  });
  migrateVotes();
}

const get = db.prepare('SELECT * FROM users WHERE id=?');
function ensureUser(id, starting) {
  db.prepare('INSERT OR IGNORE INTO users(id,wallet) VALUES(?,?)').run(id, starting);
  return get.get(id);
}

function registerUser(id, starting) {
  ensureUser(id, starting);
  db.prepare('UPDATE users SET registered=1 WHERE id=?').run(id);
  return get.get(id);
}
function addWallet(id,n){ensureUser(id,0);db.prepare('UPDATE users SET wallet=wallet+? WHERE id=?').run(n,id);return true}
function takeWallet(id,n){const r=db.prepare('UPDATE users SET wallet=wallet-? WHERE id=? AND wallet>=?').run(n,id,n);return r.changes===1}
function addBank(id,n){db.prepare('UPDATE users SET bank=bank+? WHERE id=?').run(n,id);return true}
function takeBank(id,n){const r=db.prepare('UPDATE users SET bank=bank-? WHERE id=? AND bank>=?').run(n,id,n);return r.changes===1}

function deposit(id, amount) {
  const n = Math.max(0, Math.floor(Number(amount) || 0));
  if (n <= 0) return { success: false, reason: 'invalid_amount' };
  const d = normalizeUserId(id);
  const tx = db.transaction(() => {
    const user = get.get(d) || get.get(String(id));
    if (!user) return { success: false, reason: 'user_not_found' };
    if ((user.wallet || 0) < n) return { success: false, reason: 'insufficient_funds', wallet: user.wallet };
    db.prepare('UPDATE users SET wallet = wallet - ?, bank = bank + ? WHERE id = ?').run(n, n, user.id);
    recordLedger(user.id, 'BANK_DEPOSIT', n, 'Depósito na conta bancária');
    return { success: true, amount: n, wallet: user.wallet - n, bank: user.bank + n };
  });
  return tx();
}

function withdraw(id, amount) {
  const n = Math.max(0, Math.floor(Number(amount) || 0));
  if (n <= 0) return { success: false, reason: 'invalid_amount' };
  const d = normalizeUserId(id);
  const tx = db.transaction(() => {
    const user = get.get(d) || get.get(String(id));
    if (!user) return { success: false, reason: 'user_not_found' };
    if ((user.bank || 0) < n) return { success: false, reason: 'insufficient_funds', bank: user.bank };
    db.prepare('UPDATE users SET bank = bank - ?, wallet = wallet + ? WHERE id = ?').run(n, n, user.id);
    recordLedger(user.id, 'BANK_WITHDRAW', n, 'Levantamento da conta bancária');
    return { success: true, amount: n, wallet: user.wallet + n, bank: user.bank - n };
  });
  return tx();
}

function takeWalletAndBank(id, n) {
  const amountToTake = Math.max(0, Math.floor(Number(n) || 0));
  if (amountToTake <= 0) return { success: false, reason: 'invalid_amount' };

  const tx = db.transaction(() => {
    const user = get.get(id);
    if (!user) return { success: false, reason: 'user_not_found' };
    const wallet = user.wallet || 0;
    const bank = user.bank || 0;
    const total = wallet + bank;

    if (total < amountToTake) {
      return { success: false, reason: 'insufficient_funds', wallet, bank, total };
    }

    let takenFromWallet = 0;
    let takenFromBank = 0;

    if (wallet >= amountToTake) {
      takenFromWallet = amountToTake;
      db.prepare('UPDATE users SET wallet = wallet - ? WHERE id = ?').run(amountToTake, id);
    } else {
      takenFromWallet = wallet;
      takenFromBank = amountToTake - wallet;
      db.prepare('UPDATE users SET wallet = 0 WHERE id = ?').run(id);
      db.prepare('UPDATE users SET bank = bank - ? WHERE id = ?').run(takenFromBank, id);
    }

    const updated = get.get(id);
    return {
      success: true,
      takenTotal: amountToTake,
      takenFromWallet,
      takenFromBank,
      remainingWallet: updated.wallet,
      remainingBank: updated.bank,
      remainingTotal: updated.wallet + updated.bank
    };
  });

  return tx();
}

function normalizeUserId(userId) {
  if (!userId) return '';
  const s = String(userId).trim();
  const withoutDomain = s.replace(/@.*$/, '');
  const digits = withoutDomain.replace(/\D/g, '');
  return digits.length >= 6 ? digits : withoutDomain;
}

function recordLedger(userId, operationType, amount, details = '') {
  try {
    const d = normalizeUserId(userId);
    const u = get.get(d) || { wallet: 0, bank: 0 };
    db.prepare(`
      INSERT INTO economic_ledger (user_id, operation_type, amount, wallet_balance, bank_balance, details, created_at)
      VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    `).run(d, operationType, Math.round(amount), u.wallet || 0, u.bank || 0, String(details || ''));
  } catch (err) {
    console.error('[LEDGER] Erro ao registar ledger:', err);
  }
}

function transfer(from, to, n, withTax = false) {
  const fromClean = normalizeUserId(from);
  const toClean = normalizeUserId(to);
  const amountToTransfer = Math.floor(Number(n) || 0);
  if (amountToTransfer <= 0) return false;

  const tx = db.transaction(() => {
    const fee = withTax ? Math.floor(amountToTransfer * 0.05) : 0;
    const received = amountToTransfer - fee;

    const r = db.prepare('UPDATE users SET wallet = wallet - ? WHERE id = ? AND wallet >= ?')
      .run(amountToTransfer, fromClean, amountToTransfer);
    if (!r.changes) return false;

    db.prepare('UPDATE users SET wallet = wallet + ? WHERE id = ?').run(received, toClean);

    if (fee > 0) {
      db.prepare('UPDATE bank_treasury SET balance = balance + ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1')
        .run(fee);
    }

    recordLedger(fromClean, 'TRANSFER_OUT', amountToTransfer, `Para ${toClean}${fee > 0 ? ` (Taxa P2P: ${fee})` : ''}`);
    recordLedger(toClean, 'TRANSFER_IN', received, `De ${fromClean}`);
    if (fee > 0) {
      recordLedger(fromClean, 'P2P_TAX_TREASURY', fee, `Taxa de transferência P2P de 5%`);
    }

    return { success: true, transferred: amountToTransfer, received, fee };
  });

  return tx();
}
function setJob(id,job){db.prepare('UPDATE users SET job=? WHERE id=?').run(job,id);return true}
function vote(voter, target, category, groupId = 'legacy') {
 try {
  db.prepare('INSERT INTO votes(voter,target,category,group_id) VALUES(?,?,?,?)')
    .run(voter, target, category, groupId);
  return true;
 } catch(e) {
  if (String(e.code || '').startsWith('SQLITE_CONSTRAINT')) return false;
  throw e;
 }
}
function rankVotes(category, groupId = 'legacy') {
 return db.prepare(
  'SELECT target,COUNT(*) AS votes FROM votes WHERE category=? AND group_id=? GROUP BY target ORDER BY votes DESC,target LIMIT 10'
 ).all(category, groupId);
}
function addXp(id,n){
 ensureUser(id,0);
 db.prepare('UPDATE users SET xp=xp+? WHERE id=?').run(n,id);
 const u=get.get(id);
 if (u) {
  const level=Math.floor(Math.sqrt((u.xp||0)/100))+1;
  db.prepare('UPDATE users SET level=? WHERE id=?').run(level,id);
 }
}
function addItem(id,item,qty){db.prepare(`INSERT INTO inventory(user_id,item,qty) VALUES(?,?,?) ON CONFLICT(user_id,item) DO UPDATE SET qty=qty+excluded.qty`).run(id,item,qty)}
function removeItem(id,item,qty){
 const tx=db.transaction(()=>{const r=db.prepare('UPDATE inventory SET qty=qty-? WHERE user_id=? AND item=? AND qty>=?').run(qty,id,item,qty);if(!r.changes)return false;db.prepare('DELETE FROM inventory WHERE user_id=? AND item=? AND qty<=0').run(id,item);return true;});
 return tx();
}

const recordGroupActivityStmt = db.prepare(`
  INSERT INTO group_activity(group_id,user_id,last_seen)
  VALUES(?,?,?)
  ON CONFLICT(group_id,user_id)
  DO UPDATE SET last_seen=excluded.last_seen
`);

function recordGroupActivity(groupId, userId, timestamp = Date.now()) {
  if (!groupId || !userId) return;
  recordGroupActivityStmt.run(String(groupId), String(userId), timestamp);
}
function getInactiveGroupMembers(groupId, cutoff) {
  return db.prepare(`SELECT user_id,last_seen FROM group_activity
    WHERE group_id=? AND last_seen<? ORDER BY last_seen ASC`)
    .all(String(groupId), cutoff);
}

function getGroupSettings(groupId) {
  const defaults = {
    rpg_enabled: 0,
    group_games_enabled: 0,
    isekai_enabled: 0,
    quiz_difficulty: 'medio'
  };
  if (!groupId) return defaults;
  return db.prepare(
    'SELECT rpg_enabled, group_games_enabled, isekai_enabled, quiz_difficulty FROM group_settings WHERE group_id=?'
  ).get(String(groupId)) || defaults;
}

function setGroupQuizDifficulty(groupId, difficulty) {
  const allowed = ['facil', 'medio', 'dificil', 'especialista'];
  if (!groupId || !allowed.includes(difficulty)) return false;

  db.prepare(
    `INSERT INTO group_settings (group_id, quiz_difficulty, updated_at)
     VALUES (?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(group_id) DO UPDATE SET
       quiz_difficulty=excluded.quiz_difficulty,
       updated_at=CURRENT_TIMESTAMP`
  ).run(String(groupId), difficulty);

  return true;
}

function setGroupMode(groupId, mode, enabled) {
  const column = mode === 'rpg'
    ? 'rpg_enabled'
    : mode === 'group_games'
      ? 'group_games_enabled'
      : mode === 'isekai'
        ? 'isekai_enabled'
        : null;

  if (!groupId || !column) return false;

  db.prepare(
    `INSERT INTO group_settings (group_id, ${column}, updated_at)
     VALUES (?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(group_id) DO UPDATE SET
       ${column}=excluded.${column},
       updated_at=CURRENT_TIMESTAMP`
  ).run(String(groupId), enabled ? 1 : 0);

  return true;
}

function setIsekaiEnabled(groupId, enabled) {
  if (!groupId) return false;
  db.prepare(`
    INSERT INTO group_settings (group_id, isekai_enabled, updated_at)
    VALUES (?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(group_id) DO UPDATE SET
      isekai_enabled = excluded.isekai_enabled,
      updated_at = CURRENT_TIMESTAMP
  `).run(String(groupId), enabled ? 1 : 0);
  return true;
}

function getIsekaiEnabled(groupId) {
  if (!groupId) return false;
  const s = getGroupSettings(groupId);
  return Boolean(s && s.isekai_enabled);
}

// -------------------------------------------------------------
// COMANDOS PERSONALIZADOS GLOBAIS DO DONO (PRESERVADOS)
// -------------------------------------------------------------
function getCustomCommand(name) {
  if (!name) return null;
  const clean = String(name).toLowerCase().trim().replace(/^!+/, '');
  return db.prepare('SELECT * FROM custom_commands WHERE name = ?').get(clean);
}

function setCustomCommand(name, response, creator = 'owner') {
  if (!name || !response) return false;
  const clean = String(name).toLowerCase().trim().replace(/^!+/, '');
  db.prepare(`
    INSERT INTO custom_commands (name, response, created_by, updated_at)
    VALUES (?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(name) DO UPDATE SET
      response = excluded.response,
      updated_at = CURRENT_TIMESTAMP
  `).run(clean, String(response).trim(), String(creator));
  return true;
}

function deleteCustomCommand(name) {
  if (!name) return false;
  const clean = String(name).toLowerCase().trim().replace(/^!+/, '');
  const r = db.prepare('DELETE FROM custom_commands WHERE name = ?').run(clean);
  return r.changes > 0;
}

function listCustomCommands() {
  return db.prepare('SELECT name, response, created_by, updated_at FROM custom_commands ORDER BY name ASC').all();
}

// -------------------------------------------------------------
// COMANDOS PERSONALIZADOS DOS UTILIZADORES (POR GRUPO, MÁX. 5)
// -------------------------------------------------------------
function getUserCustomCommandCount(groupId, userId) {
  if (!groupId || !userId) return 0;
  const r = db.prepare('SELECT COUNT(*) AS cnt FROM user_custom_commands WHERE group_id = ? AND user_id = ?').get(String(groupId), String(userId));
  return r ? r.cnt : 0;
}

function getUserCustomCommand(groupId, name) {
  if (!groupId || !name) return null;
  const clean = String(name).toLowerCase().trim().replace(/^!+/, '');
  return db.prepare('SELECT * FROM user_custom_commands WHERE group_id = ? AND name = ?').get(String(groupId), clean);
}

function createUserCustomCommand(groupId, userId, name, type, content, isPublic = 0) {
  if (!groupId || !userId || !name || !content) return { success: false, reason: 'missing_fields' };
  const clean = String(name).toLowerCase().trim().replace(/^!+/, '');
  if (!/^[a-z0-9_]{1,20}$/.test(clean)) return { success: false, reason: 'invalid_name' };

  const count = getUserCustomCommandCount(groupId, userId);
  if (count >= 5) return { success: false, reason: 'limit_reached' };

  const existing = getUserCustomCommand(groupId, clean);
  if (existing) return { success: false, reason: 'already_exists' };

  try {
    db.prepare(`
      INSERT INTO user_custom_commands (group_id, user_id, name, type, content, is_public, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    `).run(String(groupId), String(userId), clean, String(type || 'text'), String(content), isPublic ? 1 : 0);
    return { success: true, name: clean };
  } catch (err) {
    return { success: false, reason: err.message };
  }
}

function updateUserCustomCommand(groupId, name, updates = {}) {
  if (!groupId || !name) return false;
  const clean = String(name).toLowerCase().trim().replace(/^!+/, '');
  const cur = getUserCustomCommand(groupId, clean);
  if (!cur) return false;

  const content = updates.content !== undefined ? String(updates.content) : cur.content;
  const type = updates.type !== undefined ? String(updates.type) : cur.type;
  const isPublic = updates.is_public !== undefined ? (updates.is_public ? 1 : 0) : cur.is_public;

  const r = db.prepare(`
    UPDATE user_custom_commands
    SET content = ?, type = ?, is_public = ?, updated_at = CURRENT_TIMESTAMP
    WHERE group_id = ? AND name = ?
  `).run(content, type, isPublic, String(groupId), clean);
  return r.changes > 0;
}

function deleteUserCustomCommand(groupId, name) {
  if (!groupId || !name) return false;
  const clean = String(name).toLowerCase().trim().replace(/^!+/, '');
  const r = db.prepare('DELETE FROM user_custom_commands WHERE group_id = ? AND name = ?').run(String(groupId), clean);
  return r.changes > 0;
}

function listUserCustomCommands(groupId, userId) {
  if (!groupId || !userId) return [];
  return db.prepare('SELECT * FROM user_custom_commands WHERE group_id = ? AND user_id = ? ORDER BY name ASC').all(String(groupId), String(userId));
}

function listAllGroupCustomCommands(groupId) {
  if (!groupId) return [];
  return db.prepare('SELECT * FROM user_custom_commands WHERE group_id = ? ORDER BY name ASC').all(String(groupId));
}

// -------------------------------------------------------------
// SISTEMA DE DADOS DO MODO ISEKAI RPG
// -------------------------------------------------------------
function getIsekaiCharacter(groupId, userId) {
  if (!groupId || !userId) return null;
  const exact = db.prepare('SELECT * FROM isekai_characters WHERE group_id = ? AND user_id = ?').get(String(groupId), String(userId));
  if (exact) return exact;
  const d = String(userId).replace(/\D/g, '');
  if (d && d.length >= 6) {
    return db.prepare('SELECT * FROM isekai_characters WHERE group_id = ? AND (user_id LIKE ? OR user_id = ?) LIMIT 1')
      .get(String(groupId), `%${d}%`, d);
  }
  return null;
}

function createIsekaiCharacter(groupId, userId, name, className, stats) {
  if (!groupId || !userId || !name || !className) return { success: false, reason: 'missing_fields' };
  const existing = getIsekaiCharacter(groupId, userId);
  if (existing) return { success: false, reason: 'already_exists' };

  try {
    db.prepare(`
      INSERT INTO isekai_characters (
        group_id, user_id, name, class, level, xp, hp, max_hp, mp, max_mp,
        atk, def, agi, crit, coins, updated_at
      ) VALUES (?, ?, ?, ?, 1, 0, ?, ?, ?, ?, ?, ?, ?, ?, 100, CURRENT_TIMESTAMP)
    `).run(
      String(groupId), String(userId), String(name), String(className).toLowerCase(),
      stats.hp, stats.maxHp, stats.mp, stats.maxMp,
      stats.atk, stats.def, stats.agi, stats.crit
    );
    return { success: true, character: getIsekaiCharacter(groupId, userId) };
  } catch (err) {
    return { success: false, reason: err.message };
  }
}

function updateIsekaiCharacter(groupId, userId, updates = {}) {
  const cur = getIsekaiCharacter(groupId, userId);
  if (!cur) return false;

  const fields = [];
  const values = [];

  for (const [k, v] of Object.entries(updates)) {
    if (['hp', 'max_hp', 'mp', 'max_mp', 'atk', 'def', 'agi', 'crit', 'coins', 'weapon', 'armor', 'shield', 'amulet', 'missions_completed', 'battles_won', 'battles_lost', 'adventurer_rank', 'guild_registered', 'weapon_level', 'destiny_path', 'hero_villain_rank', 'dungeon_boss_kills', 'dungeon_floors_cleared', 'initial_mobs_cleared', 'armor_level', 'shield_level', 'helmet_level', 'boots_level', 'ring_level', 'amulet_level', 'helmet', 'boots', 'ring'].includes(k)) {
      fields.push(`${k} = ?`);
      values.push(v);
    }
  }

  if (!fields.length) return false;
  fields.push('updated_at = CURRENT_TIMESTAMP');
  values.push(cur.group_id, cur.user_id);

  const query = `UPDATE isekai_characters SET ${fields.join(', ')} WHERE group_id = ? AND user_id = ?`;
  const r = db.prepare(query).run(...values);
  return r.changes > 0;
}

function addIsekaiXp(groupId, userId, xpGained, growth = {}) {
  const char = getIsekaiCharacter(groupId, userId);
  if (!char) return null;

  const newXp = char.xp + Math.max(0, Math.floor(xpGained));
  // Curva de progressão: Nível = floor(sqrt(XP / 50)) + 1
  const newLevel = Math.max(char.level, Math.floor(Math.sqrt(newXp / 50)) + 1);
  const leveledUp = newLevel > char.level;

  let newMaxHp = char.max_hp;
  let newMaxMp = char.max_mp;
  let newAtk = char.atk;
  let newDef = char.def;
  let newAgi = char.agi;
  let newCrit = char.crit;

  if (leveledUp) {
    const levelDiff = newLevel - char.level;
    const hpPerLevel = Math.max(500, Number(growth.hp) || 500);
    newMaxHp += hpPerLevel * levelDiff;
    newMaxMp += (growth.mp || 15) * levelDiff;
    newAtk += (growth.atk || 5) * levelDiff;
    newDef += (growth.def || 4) * levelDiff;
    newAgi += (growth.agi || 3) * levelDiff;
    newCrit += Number(((growth.crit || 0.4) * levelDiff).toFixed(1));
  }

  db.prepare(`
    UPDATE isekai_characters SET
      xp = ?, level = ?, max_hp = ?, max_mp = ?,
      hp = ?, mp = ?, atk = ?, def = ?, agi = ?, crit = ?,
      updated_at = CURRENT_TIMESTAMP
    WHERE group_id = ? AND user_id = ?
  `).run(
    newXp, newLevel, newMaxHp, newMaxMp,
    leveledUp ? newMaxHp : Math.min(char.hp, newMaxHp),
    leveledUp ? newMaxMp : Math.min(char.mp, newMaxMp),
    newAtk, newDef, newAgi, newCrit,
    String(groupId), String(userId)
  );

  return {
    leveledUp,
    oldLevel: char.level,
    newLevel,
    xpTotal: newXp
  };
}

function addIsekaiCoins(groupId, userId, amount) {
  const n = Math.max(0, Math.floor(Number(amount) || 0));
  if (n <= 0) return false;
  const r = db.prepare('UPDATE isekai_characters SET coins = coins + ?, updated_at = CURRENT_TIMESTAMP WHERE group_id = ? AND user_id = ?')
    .run(n, String(groupId), String(userId));
  return r.changes > 0;
}

function takeIsekaiCoins(groupId, userId, amount) {
  const n = Math.max(0, Math.floor(Number(amount) || 0));
  if (n <= 0) return false;
  const r = db.prepare('UPDATE isekai_characters SET coins = coins - ?, updated_at = CURRENT_TIMESTAMP WHERE group_id = ? AND user_id = ? AND coins >= ?')
    .run(n, String(groupId), String(userId), n);
  return r.changes > 0;
}

function getIsekaiInventory(groupId, userId) {
  if (!groupId || !userId) return [];
  return db.prepare('SELECT item_id, qty FROM isekai_inventory WHERE group_id = ? AND user_id = ? AND qty > 0 ORDER BY item_id ASC')
    .all(String(groupId), String(userId));
}

function addIsekaiItem(groupId, userId, itemId, qty = 1) {
  const q = Math.max(1, Math.floor(Number(qty) || 1));
  db.prepare(`
    INSERT INTO isekai_inventory (group_id, user_id, item_id, qty)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(group_id, user_id, item_id) DO UPDATE SET qty = qty + excluded.qty
  `).run(String(groupId), String(userId), String(itemId), q);
  return true;
}

function removeIsekaiItem(groupId, userId, itemId, qty = 1) {
  const q = Math.max(1, Math.floor(Number(qty) || 1));
  const tx = db.transaction(() => {
    const r = db.prepare('UPDATE isekai_inventory SET qty = qty - ? WHERE group_id = ? AND user_id = ? AND item_id = ? AND qty >= ?')
      .run(q, String(groupId), String(userId), String(itemId), q);
    if (!r.changes) return false;
    db.prepare('DELETE FROM isekai_inventory WHERE group_id = ? AND user_id = ? AND item_id = ? AND qty <= 0')
      .run(String(groupId), String(userId), String(itemId));
    return true;
  });
  return tx();
}

function equipIsekaiItem(groupId, userId, slot, itemId) {
  const allowedSlots = ['weapon', 'armor', 'shield', 'amulet'];
  if (!allowedSlots.includes(slot)) return { success: false, reason: 'invalid_slot' };

  const tx = db.transaction(() => {
    const char = getIsekaiCharacter(groupId, userId);
    if (!char) return { success: false, reason: 'no_char' };

    // Se já tinha algo equipado no slot, devolve ao inventário
    const oldItem = char[slot];
    if (oldItem) {
      addIsekaiItem(groupId, userId, oldItem, 1);
    }

    // Remove 1 unidade do novo item do inventário
    const removed = removeIsekaiItem(groupId, userId, itemId, 1);
    if (!removed) return { success: false, reason: 'not_in_inventory' };

    // Equipa o item
    db.prepare(`UPDATE isekai_characters SET ${slot} = ?, updated_at = CURRENT_TIMESTAMP WHERE group_id = ? AND user_id = ?`)
      .run(String(itemId), String(groupId), String(userId));

    return { success: true, oldItem, newItem: itemId };
  });

  return tx();
}

function unequipIsekaiItem(groupId, userId, slot) {
  const allowedSlots = ['weapon', 'armor', 'shield', 'amulet'];
  if (!allowedSlots.includes(slot)) return { success: false, reason: 'invalid_slot' };

  const tx = db.transaction(() => {
    const char = getIsekaiCharacter(groupId, userId);
    if (!char) return { success: false, reason: 'no_char' };

    const oldItem = char[slot];
    if (!oldItem) return { success: false, reason: 'empty_slot' };

    addIsekaiItem(groupId, userId, oldItem, 1);
    db.prepare(`UPDATE isekai_characters SET ${slot} = NULL, updated_at = CURRENT_TIMESTAMP WHERE group_id = ? AND user_id = ?`)
      .run(String(groupId), String(userId));

    return { success: true, unequipped: oldItem };
  });

  return tx();
}

function listIsekaiMarket(groupId) {
  if (!groupId) return [];
  return db.prepare("SELECT id, seller_id, item_id, qty, price, created_at FROM isekai_market WHERE group_id = ? AND status = 'active' ORDER BY id DESC")
    .all(String(groupId));
}

function createIsekaiMarketOffer(groupId, sellerId, itemId, qty, price) {
  const q = Math.max(1, Math.floor(Number(qty) || 1));
  const p = Math.max(1, Math.floor(Number(price) || 0));
  if (p <= 0) return { success: false, reason: 'invalid_price' };

  const tx = db.transaction(() => {
    const removed = removeIsekaiItem(groupId, sellerId, itemId, q);
    if (!removed) return { success: false, reason: 'insufficient_items' };

    const r = db.prepare(`
      INSERT INTO isekai_market (group_id, seller_id, item_id, qty, price, status)
      VALUES (?, ?, ?, ?, ?, 'active')
    `).run(String(groupId), String(sellerId), String(itemId), q, p);

    return { success: true, offerId: r.lastInsertRowid };
  });

  return tx();
}

function buyIsekaiMarketOffer(groupId, buyerId, offerId) {
  const tx = db.transaction(() => {
    const offer = db.prepare("SELECT * FROM isekai_market WHERE id = ? AND group_id = ? AND status = 'active'").get(offerId, String(groupId));
    if (!offer) return { success: false, reason: 'offer_not_found' };
    if (offer.seller_id === buyerId) return { success: false, reason: 'cannot_buy_own' };

    const buyer = getIsekaiCharacter(groupId, buyerId);
    if (!buyer || buyer.coins < offer.price) return { success: false, reason: 'insufficient_coins' };

    // Transfere moedas: debita do comprador e credita ao vendedor
    const debited = takeIsekaiCoins(groupId, buyerId, offer.price);
    if (!debited) return { success: false, reason: 'coin_transfer_failed' };

    addIsekaiCoins(groupId, offer.seller_id, offer.price);

    // Entrega o item ao comprador
    addIsekaiItem(groupId, buyerId, offer.item_id, offer.qty);

    // Marca oferta como vendida
    db.prepare("UPDATE isekai_market SET status = 'sold' WHERE id = ?").run(offerId);

    // Regista auditoria
    db.prepare('INSERT INTO isekai_audit (group_id, action, user_id, details) VALUES (?, ?, ?, ?)')
      .run(String(groupId), 'market_buy', String(buyerId), `Comprou oferta #${offerId} (${offer.qty}x ${offer.item_id}) por ${offer.price} moedas de ${offer.seller_id}`);

    return { success: true, item_id: offer.item_id, qty: offer.qty, price: offer.price, seller_id: offer.seller_id };
  });

  return tx();
}

function cancelIsekaiMarketOffer(groupId, sellerId, offerId) {
  const tx = db.transaction(() => {
    const offer = db.prepare("SELECT * FROM isekai_market WHERE id = ? AND group_id = ? AND seller_id = ? AND status = 'active'")
      .get(offerId, String(groupId), String(sellerId));
    if (!offer) return { success: false, reason: 'offer_not_found' };

    // Devolve item ao vendedor
    addIsekaiItem(groupId, sellerId, offer.item_id, offer.qty);

    // Marca como cancelada
    db.prepare("UPDATE isekai_market SET status = 'cancelled' WHERE id = ?").run(offerId);

    return { success: true, item_id: offer.item_id, qty: offer.qty };
  });

  return tx();
}

function logIsekaiAudit(groupId, action, userId, details) {
  if (!groupId || !action) return;
  db.prepare('INSERT INTO isekai_audit (group_id, action, user_id, details) VALUES (?, ?, ?, ?)')
    .run(String(groupId), String(action), String(userId || 'system'), String(details || ''));
}

function upgradeIsekaiWeapon(groupId, userId, totalCost, newLevel, atkBonus) {
  const char = getIsekaiCharacter(groupId, userId);
  if (!char) return { success: false, reason: 'no_char' };
  if (char.coins < totalCost) return { success: false, reason: 'insufficient_coins', coins: char.coins };
  if (Number(char.weapon_level || 1) >= 100) return { success: false, reason: 'max_level' };

  db.prepare(`
    UPDATE isekai_characters
    SET weapon_level = ?, atk = atk + ?, coins = coins - ?, updated_at = CURRENT_TIMESTAMP
    WHERE group_id = ? AND user_id = ?
  `).run(newLevel, atkBonus, totalCost, String(groupId), String(userId));

  return { success: true, newLevel, newAtk: char.atk + atkBonus, remainingCoins: char.coins - totalCost };
}

function registerAdventurerGuild(groupId, userId) {
  const r = db.prepare(`
    UPDATE isekai_characters
    SET guild_registered = 1, updated_at = CURRENT_TIMESTAMP
    WHERE group_id = ? AND user_id = ?
  `).run(String(groupId), String(userId));
  return r.changes > 0;
}

function promoteAdventurerRank(groupId, userId, newRank) {
  const r = db.prepare(`
    UPDATE isekai_characters
    SET adventurer_rank = ?, guild_registered = 1, updated_at = CURRENT_TIMESTAMP
    WHERE group_id = ? AND user_id = ?
  `).run(String(newRank), String(groupId), String(userId));
  return r.changes > 0;
}

function setUserAvatar(userId, filePath) {
  if (!userId || !filePath) return false;
  db.prepare(`
    INSERT INTO user_avatars(user_id, file_path, updated_at)
    VALUES(?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(user_id) DO UPDATE SET file_path = excluded.file_path, updated_at = CURRENT_TIMESTAMP
  `).run(String(userId), String(filePath));
  return true;
}

function getUserAvatar(userId) {
  if (!userId) return null;
  const exact = db.prepare('SELECT file_path FROM user_avatars WHERE user_id = ?').get(String(userId));
  if (exact) return exact.file_path;
  const d = String(userId).replace(/\D/g, '');
  if (d && d.length >= 6) {
    const row = db.prepare('SELECT file_path FROM user_avatars WHERE user_id = ? OR user_id LIKE ? LIMIT 1').get(d, `%${d}%`);
    if (row) return row.file_path;
  }
  return null;
}

function deleteUserAvatar(userId) {
  if (!userId) return false;
  const d = String(userId).replace(/\D/g, '');
  if (d && d.length >= 6) {
    db.prepare('DELETE FROM user_avatars WHERE user_id = ? OR user_id = ? OR user_id LIKE ?').run(String(userId), d, `%${d}%`);
  } else {
    db.prepare('DELETE FROM user_avatars WHERE user_id = ?').run(String(userId));
  }
  return true;
}

function setIsekaiAvatar(groupId, userId, filePath) {
  if (!groupId || !userId || !filePath) return false;
  db.prepare(`
    INSERT INTO isekai_user_avatars (group_id, user_id, file_path, updated_at)
    VALUES (?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(group_id, user_id) DO UPDATE SET file_path = excluded.file_path, updated_at = CURRENT_TIMESTAMP
  `).run(String(groupId), String(userId), String(filePath));
  return true;
}

function getIsekaiAvatar(groupId, userId) {
  if (!groupId || !userId) return null;
  const row = db.prepare('SELECT file_path FROM isekai_user_avatars WHERE group_id = ? AND user_id = ?').get(String(groupId), String(userId));
  return row ? row.file_path : null;
}

function deleteIsekaiAvatar(groupId, userId) {
  if (!groupId || !userId) return false;
  db.prepare('DELETE FROM isekai_user_avatars WHERE group_id = ? AND user_id = ?').run(String(groupId), String(userId));
  return true;
}

function getDungeonProgress(groupId, dungeonId) {
  const row = db.prepare('SELECT floor, completed FROM isekai_dungeons WHERE group_id = ? AND dungeon_id = ?')
    .get(String(groupId), String(dungeonId));
  return row || { floor: 1, completed: 0 };
}

function setDungeonProgress(groupId, dungeonId, floor, completed = 0) {
  db.prepare(`
    INSERT INTO isekai_dungeons(group_id, dungeon_id, floor, completed, updated_at)
    VALUES(?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(group_id, dungeon_id) DO UPDATE SET floor = excluded.floor, completed = excluded.completed, updated_at = CURRENT_TIMESTAMP
  `).run(String(groupId), String(dungeonId), Number(floor), Number(completed));
}

function getSoloDungeonProgress(groupId, userId, dungeonId) {
  const row = db.prepare('SELECT floor, completed FROM isekai_solo_dungeons WHERE group_id = ? AND user_id = ? AND dungeon_id = ?')
    .get(String(groupId), String(userId), String(dungeonId));
  return row || { floor: 1, completed: 0 };
}

function setSoloDungeonProgress(groupId, userId, dungeonId, floor, completed = 0) {
  db.prepare(`
    INSERT INTO isekai_solo_dungeons(group_id, user_id, dungeon_id, floor, completed, updated_at)
    VALUES(?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(group_id, user_id, dungeon_id) DO UPDATE SET floor = excluded.floor, completed = excluded.completed, updated_at = CURRENT_TIMESTAMP
  `).run(String(groupId), String(userId), String(dungeonId), Number(floor), Number(completed));
}

function getInfiniteDungeonProgress(groupId, userId) {
  const row = db.prepare('SELECT highest_floor, current_floor FROM isekai_infinite_dungeons WHERE group_id = ? AND user_id = ?')
    .get(String(groupId), String(userId));
  return row || { highest_floor: 1, current_floor: 1 };
}

function setInfiniteDungeonProgress(groupId, userId, highestFloor, currentFloor) {
  db.prepare(`
    INSERT INTO isekai_infinite_dungeons(group_id, user_id, highest_floor, current_floor, updated_at)
    VALUES(?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(group_id, user_id) DO UPDATE SET highest_floor = MAX(highest_floor, excluded.highest_floor), current_floor = excluded.current_floor, updated_at = CURRENT_TIMESTAMP
  `).run(String(groupId), String(userId), Number(highestFloor), Number(currentFloor));
}

function getTopInfiniteDungeon(groupId, limit = 10) {
  return db.prepare(`
    SELECT user_id, highest_floor FROM isekai_infinite_dungeons
    WHERE group_id = ?
    ORDER BY highest_floor DESC
    LIMIT ?
  `).all(String(groupId), Number(limit));
}

function setDestinyPath(groupId, userId, pathName, initialTier = 1) {
  return db.prepare(`
    UPDATE isekai_characters
    SET destiny_path = ?, hero_villain_rank = ?, updated_at = CURRENT_TIMESTAMP
    WHERE group_id = ? AND user_id = ?
  `).run(String(pathName).toLowerCase(), Number(initialTier) || 1, String(groupId), String(userId)).changes > 0;
}

function promoteHeroVillainRank(groupId, userId, newRank) {
  const tier = typeof newRank === 'number' ? newRank : (parseInt(newRank, 10) || 1);
  return db.prepare(`
    UPDATE isekai_characters
    SET hero_villain_rank = ?, updated_at = CURRENT_TIMESTAMP
    WHERE group_id = ? AND user_id = ?
  `).run(tier, String(groupId), String(userId)).changes > 0;
}

function incrementDungeonStats(groupId, userId, floorsClearedDelta = 1, bossKillsDelta = 0) {
  return db.prepare(`
    UPDATE isekai_characters
    SET dungeon_floors_cleared = dungeon_floors_cleared + ?,
        dungeon_boss_kills = dungeon_boss_kills + ?,
        updated_at = CURRENT_TIMESTAMP
    WHERE group_id = ? AND user_id = ?
  `).run(Number(floorsClearedDelta), Number(bossKillsDelta), String(groupId), String(userId)).changes > 0;
}

function recordCommandUsage(groupId, command) {
  if (!groupId || !command) return;
  try {
    db.prepare(`
      INSERT INTO group_command_stats(group_id, command, count)
      VALUES(?, ?, 1)
      ON CONFLICT(group_id, command) DO UPDATE SET count = count + 1
    `).run(String(groupId), String(command).toLowerCase());
  } catch {}
}

function getTopCommands(groupId, limit = 3) {
  if (!groupId) return [];
  return db.prepare(`
    SELECT command, count FROM group_command_stats
    WHERE group_id = ?
    ORDER BY count DESC
    LIMIT ?
  `).all(String(groupId), Number(limit));
}

function getBotSetting(key, defaultValue = '') {
  const row = db.prepare('SELECT value FROM bot_operation_settings WHERE key = ?').get(String(key));
  return row ? row.value : defaultValue;
}

function setBotSetting(key, value) {
  db.prepare(`
    INSERT INTO bot_operation_settings(key, value)
    VALUES(?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(String(key), String(value));
}

function allowChat(chatId, type) {
  db.prepare(`
    INSERT INTO bot_allowed_chats(chat_id, type)
    VALUES(?, ?)
    ON CONFLICT(chat_id) DO UPDATE SET type = excluded.type
  `).run(String(chatId), String(type));
}

function disallowChat(chatId) {
  db.prepare('DELETE FROM bot_allowed_chats WHERE chat_id = ?').run(String(chatId));
}

function listAllowedChats(type = null) {
  if (type) {
    return db.prepare('SELECT chat_id FROM bot_allowed_chats WHERE type = ?').all(type).map(r => r.chat_id);
  }
  return db.prepare('SELECT chat_id, type FROM bot_allowed_chats').all();
}

function blockChat(chatId, reason = '') {
  disallowChat(chatId);
  db.prepare(`
    INSERT INTO bot_blocked_chats(chat_id, reason, created_at)
    VALUES(?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(chat_id) DO UPDATE SET reason = excluded.reason
  `).run(String(chatId), String(reason));
}

function unblockChat(chatId) {
  db.prepare('DELETE FROM bot_blocked_chats WHERE chat_id = ?').run(String(chatId));
}

function isChatBlocked(chatId) {
  if (!chatId) return false;
  const row = db.prepare('SELECT chat_id FROM bot_blocked_chats WHERE chat_id = ?').get(String(chatId));
  return Boolean(row);
}

function listBlockedChats() {
  return db.prepare('SELECT chat_id, reason, created_at FROM bot_blocked_chats').all();
}

function isChatAllowed(chatId, isGroup) {
  if (isChatBlocked(chatId)) return false;

  const isGrp = typeof isGroup === 'boolean' ? isGroup : String(chatId).endsWith('@g.us');
  if (!isGrp) {
    const pvEnabled = getBotSetting('allow_pv', '1');
    if (pvEnabled === '0') {
      const allowed = db.prepare('SELECT chat_id FROM bot_allowed_chats WHERE chat_id = ? AND type = ?').get(String(chatId), 'pv');
      return Boolean(allowed);
    }
    return true;
  }

  const restrictGroups = getBotSetting('restrict_groups', '0');
  if (restrictGroups === '1') {
    const allowed = db.prepare('SELECT chat_id FROM bot_allowed_chats WHERE chat_id = ? AND type = ?').get(String(chatId), 'group');
    return Boolean(allowed);
  }

  return true;
}


// Tabelas cujos dados pertencem exclusivamente a um grupo.
// Lista confirmada através do esquema SQLite desta instalação.
const GROUP_SCOPED_TABLES = [
  'group_activity',
  'group_command_stats',
  'group_settings',
  'isekai_audit',
  'isekai_characters',
  'isekai_dungeons',
  'isekai_infinite_dungeons',
  'isekai_inventory',
  'isekai_market',
  'isekai_solo_dungeons',
  'user_custom_commands',
  'votes'
];

function listKnownGroups() {
  const union = GROUP_SCOPED_TABLES
    .map(table => `SELECT group_id FROM ${table}`)
    .join(' UNION ');

  return db.prepare(`
    SELECT DISTINCT group_id
    FROM (${union})
    WHERE group_id IS NOT NULL AND TRIM(group_id) <> ''
    ORDER BY group_id
  `).all()
    .map(row => String(row.group_id))
    .filter(id => id.endsWith('@g.us'));
}

function deleteGroupData(groupId) {
  const id = String(groupId || '').trim();

  if (!id.endsWith('@g.us')) {
    return { success: false, reason: 'invalid_group_id' };
  }

  const remove = db.transaction(() => {
    const deleted = {};

    for (const table of GROUP_SCOPED_TABLES) {
      deleted[table] = db
        .prepare(`DELETE FROM ${table} WHERE group_id = ?`)
        .run(id).changes;
    }

    return {
      success: true,
      groupId: id,
      deleted,
      totalRows: Object.values(deleted).reduce((sum, n) => sum + n, 0)
    };
  });

  return remove();
}



function upgradeIsekaiEquipment(groupId, userId, slotKey, cost, newLevel, statBonus = {}) {
  const char = getIsekaiCharacter(groupId, userId);
  if (!char) return { success: false, reason: 'Personagem não encontrada' };
  if (char.coins < cost) return { success: false, reason: 'Moedas insuficientes' };

  const validSlots = {
    weapon: { col: 'weapon_level', stat: 'atk', defaultAdd: 3 },
    arma: { col: 'weapon_level', stat: 'atk', defaultAdd: 3 },
    armor: { col: 'armor_level', stat: 'def', defaultAdd: 3 },
    armadura: { col: 'armor_level', stat: 'def', defaultAdd: 3 },
    shield: { col: 'shield_level', stat: 'def', defaultAdd: 3 },
    escudo: { col: 'shield_level', stat: 'def', defaultAdd: 3 },
    helmet: { col: 'helmet_level', stat: 'def', defaultAdd: 2 },
    capacete: { col: 'helmet_level', stat: 'def', defaultAdd: 2 },
    elmo: { col: 'helmet_level', stat: 'def', defaultAdd: 2 },
    boots: { col: 'boots_level', stat: 'agi', defaultAdd: 2 },
    botas: { col: 'boots_level', stat: 'agi', defaultAdd: 2 },
    ring: { col: 'ring_level', stat: 'atk', defaultAdd: 2 },
    anel: { col: 'ring_level', stat: 'atk', defaultAdd: 2 },
    amulet: { col: 'amulet_level', stat: 'max_hp', defaultAdd: 30 },
    amuleto: { col: 'amulet_level', stat: 'max_hp', defaultAdd: 30 }
  };

  const slotInfo = validSlots[String(slotKey || '').toLowerCase()];
  if (!slotInfo) return { success: false, reason: 'Slot de equipamento inválido' };

  const levelCol = slotInfo.col;
  const updates = {
    coins: char.coins - cost,
    [levelCol]: newLevel
  };

  if (statBonus.atk) updates.atk = char.atk + statBonus.atk;
  if (statBonus.def) updates.def = char.def + statBonus.def;
  if (statBonus.agi) updates.agi = char.agi + statBonus.agi;
  if (statBonus.crit) updates.crit = Number((char.crit + statBonus.crit).toFixed(1));
  if (statBonus.maxHp) {
    updates.max_hp = char.max_hp + statBonus.maxHp;
    updates.hp = Math.min(updates.max_hp, char.hp + statBonus.maxHp);
  }
  if (statBonus.maxMp) {
    updates.max_mp = char.max_mp + statBonus.maxMp;
    updates.mp = Math.min(updates.max_mp, char.mp + statBonus.maxMp);
  }

  const ok = updateIsekaiCharacter(groupId, userId, updates);
  if (!ok) return { success: false, reason: 'Falha ao atualizar base de dados' };

  return {
    success: true,
    newLevel,
    remainingCoins: updates.coins,
    newAtk: updates.atk || char.atk,
    newDef: updates.def || char.def
  };
}

function batchLevelUp(groupId, userId, targetLevel, growth = {}) {
  const char = getIsekaiCharacter(groupId, userId);
  if (!char) return { success: false, reason: 'Personagem não encontrada' };

  const currentLevel = char.level;
  const target = Math.max(1, Math.min(100, Number(targetLevel) || 1));
  if (target <= currentLevel) {
    return { success: false, reason: `O nível alvo (${target}) deve ser superior ao teu nível atual (${currentLevel}).` };
  }

  const levelsToGain = target - currentLevel;
  const hpGainPerLevel = Math.max(500, Number(growth.hp) || 500);
  const hpGained = hpGainPerLevel * levelsToGain;
  const mpGained = (growth.mp || 15) * levelsToGain;
  const atkGained = (growth.atk || 5) * levelsToGain;
  const defGained = (growth.def || 4) * levelsToGain;
  const agiGained = (growth.agi || 3) * levelsToGain;
  const critGained = Number(((growth.crit || 0.4) * levelsToGain).toFixed(1));

  const targetXp = Math.max(char.xp, 50 * Math.pow(target - 1, 2));

  const newMaxHp = char.max_hp + hpGained;
  const newMaxMp = char.max_mp + mpGained;
  const newAtk = char.atk + atkGained;
  const newDef = char.def + defGained;
  const newAgi = char.agi + agiGained;
  const newCrit = Number((char.crit + critGained).toFixed(1));

  const r = db.prepare(`
    UPDATE isekai_characters SET
      level = ?, xp = ?, max_hp = ?, max_mp = ?,
      hp = ?, mp = ?, atk = ?, def = ?, agi = ?, crit = ?,
      updated_at = CURRENT_TIMESTAMP
    WHERE group_id = ? AND user_id = ?
  `).run(
    target, targetXp, newMaxHp, newMaxMp,
    newMaxHp, newMaxMp, newAtk, newDef, newAgi, newCrit,
    String(groupId), String(userId)
  );

  if (r.changes <= 0) return { success: false, reason: 'Falha ao gravar evolução' };

  return {
    success: true,
    oldLevel: currentLevel,
    newLevel: target,
    levelsGained: levelsToGain,
    hpGained,
    mpGained,
    atkGained,
    defGained,
    agiGained,
    critGained,
    totalHp: newMaxHp,
    totalMp: newMaxMp,
    totalAtk: newAtk,
    totalDef: newDef
  };
}

function deductIsekaiXp(groupId, userId, amount) {
  const n = Math.max(0, Math.floor(Number(amount) || 0));
  if (n <= 0) return false;
  const r = db.prepare('UPDATE isekai_characters SET xp = MAX(0, xp - ?), updated_at = CURRENT_TIMESTAMP WHERE group_id = ? AND user_id = ?')
    .run(n, String(groupId), String(userId));
  return r.changes > 0;
}

function transferIsekaiItem(groupId, fromUserId, toUserId, itemId, qty = 1) {
  const q = Math.max(1, parseInt(qty, 10) || 1);
  const userItem = db.prepare('SELECT qty FROM isekai_inventory WHERE group_id = ? AND user_id = ? AND item_id = ?')
    .get(String(groupId), String(fromUserId), String(itemId));

  if (!userItem || userItem.qty < q) return false;

  db.transaction(() => {
    if (userItem.qty === q) {
      db.prepare('DELETE FROM isekai_inventory WHERE group_id = ? AND user_id = ? AND item_id = ?')
        .run(String(groupId), String(fromUserId), String(itemId));
    } else {
      db.prepare('UPDATE isekai_inventory SET qty = qty - ? WHERE group_id = ? AND user_id = ? AND item_id = ?')
        .run(q, String(groupId), String(fromUserId), String(itemId));
    }
    db.prepare(`
      INSERT INTO isekai_inventory (group_id, user_id, item_id, qty)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(group_id, user_id, item_id) DO UPDATE SET qty = qty + ?
    `).run(String(groupId), String(toUserId), String(itemId), q, q);
  })();

  return true;
}

// =============================================================
// SISTEMA DE BANCO ESTATAL (EMPRÉSTIMOS, CRÉDITO & TESOURO)
// =============================================================

const LOAN_TERM_MS = 7 * 24 * 60 * 60 * 1000; // 7 dias (168h) para quitação
const DAILY_PENALTY_RATE = 0.02; // 2% de multa ao dia após vencimento

function getTreasury() {
  const row = db.prepare('SELECT * FROM bank_treasury WHERE id = 1').get();
  return row || { balance: 50000000, total_lent: 0, total_interest_earned: 0 };
}

function checkAndUpdateLoanStatus(userId) {
  if (!userId) return null;
  const d = normalizeUserId(userId);
  const loan = db.prepare(`SELECT * FROM user_loans WHERE (user_id = ? OR user_id = ?) AND status IN ('active', 'defaulted') ORDER BY id DESC LIMIT 1`).get(String(userId), d);
  if (!loan) return null;

  const createdAt = Date.parse(loan.created_at) || Date.now();
  const elapsed = Date.now() - createdAt;
  const isOverdue = elapsed > LOAN_TERM_MS;
  const remaining = loan.total_due - loan.amount_paid;

  if (remaining <= 0) {
    db.prepare(`UPDATE user_loans SET status = 'paid', paid_at = CURRENT_TIMESTAMP WHERE id = ?`).run(loan.id);
    loan.status = 'paid';
    return loan;
  }

  if (isOverdue && loan.status !== 'defaulted') {
    const overdueDays = Math.max(1, Math.floor((elapsed - LOAN_TERM_MS) / (24 * 3600 * 1000)));
    const penalty = Math.floor(remaining * DAILY_PENALTY_RATE * overdueDays);

    const tx = db.transaction(() => {
      db.prepare(`UPDATE user_loans SET status = 'defaulted', total_due = total_due + ? WHERE id = ?`).run(penalty, loan.id);
      recordLedger(d, 'LOAN_DEFAULT_PENALTY', penalty, `Penalização por mora de ${overdueDays} dia(s)`);
    });
    tx();

    loan.status = 'defaulted';
    loan.total_due += penalty;
  }

  loan.isDefaulted = loan.status === 'defaulted';
  loan.remaining = Math.max(0, loan.total_due - loan.amount_paid);
  loan.hoursRemaining = Math.max(0, (LOAN_TERM_MS - elapsed) / (1000 * 3600));
  loan.isOverdue = isOverdue;

  return loan;
}

function getUserActiveLoan(userId) {
  return checkAndUpdateLoanStatus(userId);
}

function getMaxLoanLimit(userLevel = 1) {
  const lvl = Math.max(1, parseInt(userLevel, 10) || 1);
  return Math.min(150000, 5000 + (lvl * 2500));
}

function takeLoan(userId, requestedAmount, userLevel = 1) {
  const d = normalizeUserId(userId);
  const amount = parseInt(requestedAmount, 10);
  if (!amount || amount <= 0) {
    return { success: false, reason: 'invalid_amount' };
  }

  const maxLimit = getMaxLoanLimit(userLevel);
  if (amount > maxLimit) {
    return { success: false, reason: 'limit_exceeded', maxLimit };
  }

  const activeLoan = getUserActiveLoan(d) || getUserActiveLoan(userId);
  if (activeLoan && (activeLoan.status === 'active' || activeLoan.status === 'defaulted')) {
    const remaining = activeLoan.total_due - activeLoan.amount_paid;
    return { 
      success: false, 
      reason: 'already_has_loan', 
      activeLoan, 
      remaining, 
      isDefaulted: activeLoan.status === 'defaulted' 
    };
  }

  const treasury = getTreasury();
  if (treasury.balance < amount) {
    return { success: false, reason: 'treasury_insufficient', treasuryBalance: treasury.balance };
  }

  const totalDue = Math.ceil(amount * 1.10); // 10% de juros fixos

  const txn = db.transaction(() => {
    db.prepare('UPDATE bank_treasury SET balance = balance - ?, total_lent = total_lent + ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1')
      .run(amount, amount);

    db.prepare(`
      INSERT INTO user_loans (user_id, principal, interest_rate, total_due, amount_paid, status, created_at)
      VALUES (?, ?, 0.10, ?, 0, 'active', CURRENT_TIMESTAMP)
    `).run(d, amount, totalDue);

    ensureUser(d, 0);
    addWallet(d, amount);

    recordLedger(d, 'LOAN_DISBURSEMENT', amount, `Empréstimo concedido (Principal: ${amount}, Total devido: ${totalDue})`);
  });

  txn();

  return {
    success: true,
    principal: amount,
    interest: totalDue - amount,
    totalDue,
    maxLimit,
    termDays: 7
  };
}

function repayLoan(userId, paymentAmount) {
  const d = normalizeUserId(userId);
  const loan = getUserActiveLoan(d) || getUserActiveLoan(userId);
  if (!loan) {
    return { success: false, reason: 'no_active_loan' };
  }

  const remaining = loan.total_due - loan.amount_paid;
  let user = get.get(d) || get.get(String(userId)) || { wallet: 0 };

  const isAll = String(paymentAmount).toLowerCase() === 'tudo' || String(paymentAmount).toLowerCase() === 'total';
  let toPay = isAll ? remaining : parseInt(paymentAmount, 10);

  if (!toPay || toPay <= 0) {
    return { success: false, reason: 'invalid_amount', remaining };
  }

  toPay = Math.min(toPay, remaining);

  if (user.wallet < toPay) {
    return { success: false, reason: 'insufficient_wallet', wallet: user.wallet, toPay, remaining };
  }

  const fullyPaid = (loan.amount_paid + toPay) >= loan.total_due;
  const interestPortion = Math.floor(toPay * (0.10 / 1.10));

  const txn = db.transaction(() => {
    takeWallet(user.id, toPay);

    db.prepare('UPDATE bank_treasury SET balance = balance + ?, total_interest_earned = total_interest_earned + ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1')
      .run(toPay, interestPortion);

    if (fullyPaid) {
      db.prepare(`UPDATE user_loans SET amount_paid = total_due, status = 'paid', paid_at = CURRENT_TIMESTAMP WHERE id = ?`)
        .run(loan.id);
    } else {
      db.prepare('UPDATE user_loans SET amount_paid = amount_paid + ? WHERE id = ?')
        .run(toPay, loan.id);
    }

    recordLedger(d, 'LOAN_REPAYMENT', toPay, `Amortização de empréstimo (Restante: ${Math.max(0, remaining - toPay)})`);
  });

  txn();

  return {
    success: true,
    paid: toPay,
    remaining: Math.max(0, remaining - toPay),
    fullyPaid
  };
}

// =============================================================
// SISTEMA DE INVESTIMENTOS & IMÓVEIS (EQUILÍBRIO & ANTI-INFLAÇÃO)
// =============================================================

const MAX_ACCRUAL_HOURS = 24; // Teto de 24 horas de acúmulo contínuo

const PROPERTIES_CATALOG = {
  quarto: {
    id: 'quarto',
    name: 'Quarto Estudantil',
    desc: 'Quarto para arrendamento universitário',
    price: 1500,
    yieldPerHour: 8,
    icon: '🛏️'
  },
  kitnet: {
    id: 'kitnet',
    name: 'Kitnet Compacta',
    desc: 'Kitnet mobiliada em bairro residencial',
    price: 5000,
    yieldPerHour: 25,
    icon: '🏠'
  },
  apartamento: {
    id: 'apartamento',
    name: 'Apartamento T2',
    desc: 'Apartamento com varanda no centro urbano',
    price: 15000,
    yieldPerHour: 70,
    icon: '🏢'
  },
  vivenda: {
    id: 'vivenda',
    name: 'Vivenda de Luxo',
    desc: 'Vivenda com piscina privativa e segurança 24h',
    price: 45000,
    yieldPerHour: 190,
    icon: '🏡'
  },
  predio: {
    id: 'predio',
    name: 'Prédio Comercial',
    desc: 'Edifício com escritórios corporativos e clínicas',
    price: 150000,
    yieldPerHour: 600,
    icon: '🏬'
  },
  shopping: {
    id: 'shopping',
    name: 'Shopping EXIT 8',
    desc: 'Centro comercial com dezenas de lojas e cinemas',
    price: 500000,
    yieldPerHour: 1800,
    icon: '🏙️'
  }
};

function calculateDiminishingYield(baseYield, count) {
  if (!count || count <= 0) return 0;
  let totalYield = 0;
  for (let i = 1; i <= count; i++) {
    if (i <= 2) {
      totalYield += baseYield * 1.0;
    } else if (i <= 5) {
      totalYield += baseYield * 0.8;
    } else if (i <= 10) {
      totalYield += baseYield * 0.6;
    } else {
      totalYield += baseYield * 0.4;
    }
  }
  return Math.round(totalYield * 100) / 100;
}

function getPropertiesCatalog() {
  return PROPERTIES_CATALOG;
}

function getUserProperties(userId) {
  const d = normalizeUserId(userId);
  const rows = db.prepare('SELECT * FROM user_properties WHERE user_id = ? OR user_id = ?').all(d, String(userId));
  const now = Date.now();

  return rows.map(r => {
    const meta = PROPERTIES_CATALOG[r.property_id] || {
      id: r.property_id,
      name: r.property_id,
      desc: '',
      price: 0,
      yieldPerHour: 0,
      icon: '🏢'
    };
    const rawHours = Math.max(0, (now - r.last_collected_at) / (1000 * 60 * 60));
    const hours = Math.min(MAX_ACCRUAL_HOURS, rawHours);
    const effectiveHourlyYield = calculateDiminishingYield(meta.yieldPerHour, r.count);
    const grossAccrued = Math.floor(hours * effectiveHourlyYield);
    const tax = Math.floor(grossAccrued * 0.10); // 10% imposto imobiliário para tesouro
    const maintenance = Math.floor(grossAccrued * 0.15); // 15% taxa manutenção queimada (sink)
    const netAccrued = Math.max(0, grossAccrued - tax - maintenance); // 75% líquido

    return {
      ...r,
      meta,
      effectiveHourlyYield,
      grossRent: grossAccrued,
      tax,
      maintenance,
      accruedRent: netAccrued,
      hoursElapsed: hours,
      rawHoursElapsed: rawHours,
      isCapped: rawHours >= MAX_ACCRUAL_HOURS
    };
  });
}

function buyProperty(userId, propertyKey, quantity = 1) {
  const d = normalizeUserId(userId);
  const key = String(propertyKey || '').toLowerCase().trim();
  const prop = PROPERTIES_CATALOG[key];

  if (!prop) {
    return { success: false, reason: 'property_not_found', catalog: PROPERTIES_CATALOG };
  }

  // Regra Anti-Alavancagem: Utilizadores com dívida em mora (defaulted) não podem comprar imóveis
  const loanCheck = checkAndUpdateLoanStatus(d);
  if (loanCheck && loanCheck.status === 'defaulted') {
    return { 
      success: false, 
      reason: 'blocked_due_to_defaulted_loan', 
      activeLoan: loanCheck,
      remainingDebt: loanCheck.remaining 
    };
  }

  const qty = Math.max(1, parseInt(quantity, 10) || 1);
  const totalCost = prop.price * qty;

  const user = get.get(d) || get.get(String(userId)) || { wallet: 0 };
  if (user.wallet < totalCost) {
    return { success: false, reason: 'insufficient_wallet', wallet: user.wallet, totalCost, prop, qty };
  }

  const now = Date.now();

  const txn = db.transaction(() => {
    takeWallet(d, totalCost);

    // Custo do imóvel vai para o tesouro do estado
    db.prepare('UPDATE bank_treasury SET balance = balance + ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1')
      .run(totalCost);

    recordLedger(d, 'PROPERTY_PURCHASE', totalCost, `Compra de ${qty}x ${prop.name}`);

    const existing = db.prepare('SELECT * FROM user_properties WHERE (user_id = ? OR user_id = ?) AND property_id = ?').get(d, String(userId), prop.id);
    if (existing) {
      const rawHours = Math.max(0, (now - existing.last_collected_at) / (1000 * 60 * 60));
      const hours = Math.min(MAX_ACCRUAL_HOURS, rawHours);
      const effectiveYield = calculateDiminishingYield(prop.yieldPerHour, existing.count);
      const gross = Math.floor(hours * effectiveYield);
      const tax = Math.floor(gross * 0.10);
      const maintenance = Math.floor(gross * 0.15);
      const net = Math.max(0, gross - tax - maintenance);

      if (net > 0) {
        addWallet(d, net);
        recordLedger(d, 'RENT_COLLECT_NET', net, `Auto-coleta pré-compra de ${prop.name}`);
      }
      if (tax > 0) {
        db.prepare('UPDATE bank_treasury SET balance = balance + ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1').run(tax);
        recordLedger(d, 'RENT_TAX_TREASURY', tax, `Imposto predial pré-compra de 10%`);
      }
      if (maintenance > 0) {
        recordLedger(d, 'RENT_MAINTENANCE_SINK', maintenance, `Manutenção predial pré-compra de 15% (sink)`);
      }

      db.prepare('UPDATE user_properties SET count = count + ?, last_collected_at = ? WHERE id = ?')
        .run(qty, now, existing.id);
    } else {
      db.prepare('INSERT INTO user_properties (user_id, property_id, count, last_collected_at) VALUES (?, ?, ?, ?)')
        .run(d, prop.id, qty, now);
    }
  });

  txn();

  return {
    success: true,
    prop,
    qty,
    totalCost,
    newCount: (db.prepare('SELECT count FROM user_properties WHERE (user_id = ? OR user_id = ?) AND property_id = ?').get(d, String(userId), prop.id)?.count || qty)
  };
}

function collectRent(userId) {
  const d = normalizeUserId(userId);
  const props = getUserProperties(d);

  if (!props.length) {
    return { success: false, reason: 'no_properties' };
  }

  let totalGross = 0;
  let totalTax = 0;
  let totalMaintenance = 0;
  let totalNet = 0;
  const breakdown = [];
  const now = Date.now();

  for (const p of props) {
    if (p.grossRent > 0) {
      totalGross += p.grossRent;
      totalTax += p.tax;
      totalMaintenance += p.maintenance;
      totalNet += p.accruedRent;
      breakdown.push({
        name: p.meta.name,
        icon: p.meta.icon,
        count: p.count,
        effectiveYield: p.effectiveHourlyYield,
        gross: p.grossRent,
        tax: p.tax,
        maintenance: p.maintenance,
        accrued: p.accruedRent,
        hours: p.hoursElapsed.toFixed(1),
        isCapped: p.isCapped
      });
    }
  }

  if (totalNet <= 0 && totalGross <= 0) {
    return { success: false, reason: 'nothing_to_collect', props };
  }

  const txn = db.transaction(() => {
    // 1. Credita valor líquido na carteira do jogador
    addWallet(d, totalNet);

    // 2. Transfere 10% de imposto para o tesouro do estado
    if (totalTax > 0) {
      db.prepare('UPDATE bank_treasury SET balance = balance + ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1')
        .run(totalTax);
    }

    // 3. Taxa de manutenção de 15% é permanentemente destruída (sink monetário)
    // 4. Atualiza timestamp de recolha para reiniciar contagem
    db.prepare('UPDATE user_properties SET last_collected_at = ? WHERE user_id = ?').run(now, d);

    // 5. Registo no histórico contabilístico
    recordLedger(d, 'RENT_COLLECT_NET', totalNet, `Coleta líquida de rendas (${breakdown.length} categorias)`);
    if (totalTax > 0) {
      recordLedger(d, 'RENT_TAX_TREASURY', totalTax, `Imposto predial (10%)`);
    }
    if (totalMaintenance > 0) {
      recordLedger(d, 'RENT_MAINTENANCE_SINK', totalMaintenance, `Manutenção imobiliária destruída (15%)`);
    }
  });

  txn();

  return {
    success: true,
    totalGross,
    totalTax,
    totalMaintenance,
    totalCollected: totalNet,
    breakdown
  };
}

function getEconomicOverview() {
  const treasury = getTreasury();
  const m1 = db.prepare(`SELECT SUM(wallet) as totalWallet, SUM(bank) as totalBank, COUNT(*) as totalUsers FROM users WHERE id != 'bot' AND id NOT LIKE 'test_%' AND id NOT LIKE 'user_re%'`).get();
  const totalMoney = (m1.totalWallet || 0) + (m1.totalBank || 0);

  const loansStats = db.prepare(`
    SELECT 
      COUNT(*) as totalLoans,
      SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) as activeLoansCount,
      SUM(CASE WHEN status = 'active' THEN (total_due - amount_paid) ELSE 0 END) as activeDebt,
      SUM(CASE WHEN status = 'defaulted' THEN 1 ELSE 0 END) as defaultedLoansCount,
      SUM(CASE WHEN status = 'defaulted' THEN (total_due - amount_paid) ELSE 0 END) as defaultedDebt
    FROM user_loans
  `).get();

  const propStats = db.prepare(`
    SELECT property_id, SUM(count) as totalUnits, COUNT(DISTINCT user_id) as totalOwners
    FROM user_properties
    GROUP BY property_id
  `).all();

  const ledgerStats = db.prepare(`
    SELECT 
      operation_type, 
      SUM(amount) as totalAmount,
      COUNT(*) as totalOps
    FROM economic_ledger
    GROUP BY operation_type
  `).all();

  return {
    m1: {
      totalCirculating: totalMoney,
      totalWallet: m1.totalWallet || 0,
      totalBank: m1.totalBank || 0,
      totalUsers: m1.totalUsers || 0
    },
    treasury: {
      balance: treasury.balance || 0,
      totalLent: treasury.total_lent || 0,
      totalInterestEarned: treasury.total_interest_earned || 0
    },
    loans: {
      activeCount: loansStats.activeLoansCount || 0,
      activeDebt: loansStats.activeDebt || 0,
      defaultedCount: loansStats.defaultedLoansCount || 0,
      defaultedDebt: loansStats.defaultedDebt || 0
    },
    properties: propStats,
    ledger: ledgerStats
  };
}

module.exports = {
  // Existentes preservados
  listKnownGroups, deleteGroupData,
  recordGroupActivity, getCustomCommand, setCustomCommand, deleteCustomCommand, listCustomCommands,
  getInactiveGroupMembers, getGroupSettings, setGroupMode, setGroupQuizDifficulty, getIsekaiEnabled, setIsekaiEnabled,
  ensureUser, registerUser, getUser: id => get.get(id), setJob, vote, rankVotes, addWallet, takeWallet,
  addBank, takeBank, takeWalletAndBank, deposit, withdraw, transfer, addXp, addItem, removeItem,
  inventory: id => db.prepare('SELECT item,qty FROM inventory WHERE user_id=? AND qty>0').all(id),
  top: () => db.prepare("SELECT id,wallet,bank,level FROM users WHERE id != 'bot' ORDER BY wallet+bank DESC LIMIT 20").all(),
  topForUsers: (ids) => {
    const unique = [...new Set((Array.isArray(ids) ? ids : []).filter(id => typeof id === 'string' && /^\d+$/.test(id) && id !== 'bot'))];
    if (!unique.length) return [];
    const placeholders = unique.map(() => '?').join(',');
    return db.prepare(`SELECT id,wallet,bank,level FROM users WHERE id IN (${placeholders}) AND id != 'bot' ORDER BY wallet+bank DESC, id ASC LIMIT 20`).all(...unique);
  },
  countUsers: () => db.prepare('SELECT COUNT(*) AS n FROM users').get().n,
  recordGame: (id, won) => { ensureUser(id, 0); return db.prepare(`UPDATE users SET ${won ? 'wins=wins+1' : 'losses=losses+1'} WHERE id=?`).run(id); },
  close: () => db.close(),
  optimizeDatabase: () => {
    try {
      db.pragma('wal_checkpoint(TRUNCATE)');
      db.pragma('optimize');
      return true;
    } catch (e) {
      return false;
    }
  },

  // Novos: Comandos personalizados dos utilizadores
  getUserCustomCommandCount,
  getUserCustomCommand,
  createUserCustomCommand,
  updateUserCustomCommand,
  deleteUserCustomCommand,
  listUserCustomCommands,
  listAllGroupCustomCommands,

  // Novos: Modo Isekai RPG
  getIsekaiCharacter,
  createIsekaiCharacter,
  updateIsekaiCharacter,
  addIsekaiXp,
  addIsekaiCoins,
  takeIsekaiCoins,
  getIsekaiInventory,
  addIsekaiItem,
  removeIsekaiItem,
  equipIsekaiItem,
  unequipIsekaiItem,
  listIsekaiMarket,
  createIsekaiMarketOffer,
  buyIsekaiMarketOffer,
  cancelIsekaiMarketOffer,
  logIsekaiAudit,

  // Novas expansões: Melhoria de Armas, Avatares, Dungeons, Top Comandos e Controlo do Bot
  upgradeIsekaiWeapon,
  upgradeIsekaiEquipment,
  batchLevelUp,
  deductIsekaiXp,
  transferIsekaiItem,
  registerAdventurerGuild,
  promoteAdventurerRank,
  setUserAvatar,
  getUserAvatar,
  deleteUserAvatar,
  setIsekaiAvatar,
  getIsekaiAvatar,
  deleteIsekaiAvatar,
  getDungeonProgress,
  setDungeonProgress,
  getSoloDungeonProgress,
  setSoloDungeonProgress,
  getInfiniteDungeonProgress,
  setInfiniteDungeonProgress,
  getTopInfiniteDungeon,
  setDestinyPath,
  promoteHeroVillainRank,
  incrementDungeonStats,
  recordCommandUsage,
  getTopCommands,
  getBotSetting,
  setBotSetting,
  allowChat,
  disallowChat,
  listAllowedChats,
  blockChat,
  unblockChat,
  isChatBlocked,
  listBlockedChats,
  isChatAllowed,

  // Banco Estatal & Investimentos Imobiliários
  getTreasury,
  getUserActiveLoan,
  checkAndUpdateLoanStatus,
  getMaxLoanLimit,
  takeLoan,
  repayLoan,
  getPropertiesCatalog,
  getUserProperties,
  buyProperty,
  collectRent,
  calculateDiminishingYield,
  getEconomicOverview,
  recordLedger,
  MAX_ACCRUAL_HOURS,
  _getRawDb: () => db
};
