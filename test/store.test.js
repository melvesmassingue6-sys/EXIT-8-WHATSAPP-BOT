const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Smoke checks for source-level guarantees; the WhatsApp network login is tested manually.
test('project has required bot and database modules', () => {
  const root = path.join(__dirname, '..');
  const pkg = require(path.join(root, 'package.json'));
  assert.ok(pkg.dependencies['whatsapp-web.js']);
  assert.ok(pkg.dependencies['better-sqlite3']);
  assert.ok(fs.existsSync(path.join(root, 'src', 'index.js')));
  assert.ok(fs.existsSync(path.join(root, 'src', 'store.js')));
});

test('commands include RPG, crash, stickers and admin', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.js'), 'utf8');
  for (const token of ["case 'trabalhar'", "case 'crash'", "case 'investir'", "case 'sticker'", "case 'dar'", "new LocalAuth"]) {
    assert.ok(source.includes(token), `missing ${token}`);
  }
});

test('takeWalletAndBank debits wallet and bank correctly', () => {
  const store = require('../src/store');
  const testId = '__test_temp_wallet_bank__';
  store.ensureUser(testId, 0);
  store.addWallet(testId, 50);
  store.addBank(testId, 100);

  // Take 30: should only touch wallet
  const r1 = store.takeWalletAndBank(testId, 30);
  assert.equal(r1.success, true);
  assert.equal(r1.takenFromWallet, 30);
  assert.equal(r1.takenFromBank, 0);
  assert.equal(r1.remainingWallet, 20);
  assert.equal(r1.remainingBank, 100);

  // Take 60: should take 20 from wallet and 40 from bank
  const r2 = store.takeWalletAndBank(testId, 60);
  assert.equal(r2.success, true);
  assert.equal(r2.takenFromWallet, 20);
  assert.equal(r2.takenFromBank, 40);
  assert.equal(r2.remainingWallet, 0);
  assert.equal(r2.remainingBank, 60);

  // Take 100: should fail (insufficient)
  const r3 = store.takeWalletAndBank(testId, 100);
  assert.equal(r3.success, false);
  assert.equal(r3.reason, 'insufficient_funds');

  // Cleanup
  store.takeBank(testId, 60);
});

test('custom commands CRUD works correctly in store', () => {
  const store = require('../src/store');
  const cmdName = '__test_cmd_temp__';
  
  // Clean up any leftovers
  store.deleteCustomCommand(cmdName);
  assert.equal(store.getCustomCommand(cmdName), undefined);

  // Create
  store.setCustomCommand(cmdName, 'Olá do teste!', 'unit_tester');
  const c1 = store.getCustomCommand(cmdName);
  assert.ok(c1);
  assert.equal(c1.name, cmdName);
  assert.equal(c1.response, 'Olá do teste!');

  // List
  const list = store.listCustomCommands();
  assert.ok(list.some(c => c.name === cmdName));

  // Update
  store.setCustomCommand(cmdName, 'Nova resposta de teste!', 'unit_tester');
  const c2 = store.getCustomCommand(cmdName);
  assert.equal(c2.response, 'Nova resposta de teste!');

  // Delete
  const deleted = store.deleteCustomCommand(cmdName);
  assert.equal(deleted, true);
  assert.equal(store.getCustomCommand(cmdName), undefined);
});

test('commands include owner panel, reset command, custom commands, and deposit all shortcuts', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.js'), 'utf8');
  for (const token of [
    "case 'dono'",
    "case 'botgrupos'",
    "case 'botping'",
    "case 'botestabilizar'",
    "case 'botreset'",
    "case 'fotobot'",
    "case 'tirar'",
    "case 'criarcomando'",
    "case 'editarcomando'",
    "case 'eliminarcomando'",
    "case 'comandos'",
    "case 'deptudo'",
    "case 'sacartudo'"
  ]) {
    assert.ok(source.includes(token), `missing ${token}`);
  }
});