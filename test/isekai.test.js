const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('../src/store');
const isekai = require('../src/isekai');

test('User Custom Commands: CRUD, limits and privacy', () => {
  const gId = 'test_group_custom_cmd';
  const uId = 'user_123';
  const uId2 = 'user_456';

  // Cleanup
  for (let i = 1; i <= 6; i++) {
    store.deleteUserCustomCommand(gId, `cmd${i}`);
  }

  // Create up to 5 commands
  for (let i = 1; i <= 5; i++) {
    const res = store.createUserCustomCommand(gId, uId, `cmd${i}`, 'text', `Resposta ${i}`, 0);
    assert.equal(res.success, true);
  }

  // 6th command must fail due to limit
  const res6 = store.createUserCustomCommand(gId, uId, 'cmd6', 'text', 'Resposta 6', 0);
  assert.equal(res6.success, false);
  assert.equal(res6.reason, 'limit_reached');

  // Verify list
  const list = store.listUserCustomCommands(gId, uId);
  assert.equal(list.length, 5);

  // Check get & privacy (private by default)
  const c1 = store.getUserCustomCommand(gId, 'cmd1');
  assert.ok(c1);
  assert.equal(c1.is_public, 0);
  assert.equal(c1.content, 'Resposta 1');

  // Change privacy to public
  store.updateUserCustomCommand(gId, 'cmd1', { is_public: 1 });
  const c1Updated = store.getUserCustomCommand(gId, 'cmd1');
  assert.equal(c1Updated.is_public, 1);

  // Group admin list
  const allInGroup = store.listAllGroupCustomCommands(gId);
  assert.equal(allInGroup.length, 5);

  // Delete a command
  const del = store.deleteUserCustomCommand(gId, 'cmd1');
  assert.equal(del, true);
  assert.equal(store.getUserCustomCommand(gId, 'cmd1'), undefined);

  // Now user has 4 commands, can create another
  const resNew = store.createUserCustomCommand(gId, uId, 'cmd_novo', 'text', '😎 Top!', 0);
  assert.equal(resNew.success, true);

  // Cleanup
  for (let i = 1; i <= 5; i++) {
    store.deleteUserCustomCommand(gId, `cmd${i}`);
  }
  store.deleteUserCustomCommand(gId, 'cmd_novo');
});

test('Isekai Mode Toggle persists per group', () => {
  const gId = 'test_group_isekai_toggle';
  assert.equal(store.getIsekaiEnabled(gId), false);

  store.setIsekaiEnabled(gId, true);
  assert.equal(store.getIsekaiEnabled(gId), true);

  store.setIsekaiEnabled(gId, false);
  assert.equal(store.getIsekaiEnabled(gId), false);
});

test('Isekai Character: creation, leveling and equipment', () => {
  const gId = 'test_group_char';
  const uId = 'hero_999';

  // Cleanup from previous runs
  const rawDb = require('better-sqlite3')('./data/bot.sqlite');
  rawDb.prepare('DELETE FROM isekai_characters WHERE group_id = ?').run(gId);
  rawDb.prepare('DELETE FROM isekai_inventory WHERE group_id = ?').run(gId);

  // Create character
  const warriorClass = isekai.CLASSES.guerreiro;
  assert.ok(warriorClass);

  const res = store.createIsekaiCharacter(gId, uId, 'Arthas', 'guerreiro', warriorClass);
  assert.equal(res.success, true);

  const char = store.getIsekaiCharacter(gId, uId);
  assert.equal(char.name, 'Arthas');
  assert.equal(char.class, 'guerreiro');
  assert.equal(char.level, 1);
  assert.equal(char.coins, 100);

  // Calculate stats
  const totalStats = isekai.calculateTotalStats(char);
  assert.equal(totalStats.atk, 18);
  assert.equal(totalStats.def, 16);

  // Add Item to inventory and equip
  store.addIsekaiItem(gId, uId, 'espada_ferro', 1);
  const inv = store.getIsekaiInventory(gId, uId);
  assert.ok(inv.some(i => i.item_id === 'espada_ferro' && i.qty >= 1));

  const equipRes = store.equipIsekaiItem(gId, uId, 'weapon', 'espada_ferro');
  assert.equal(equipRes.success, true);

  const charEquipped = store.getIsekaiCharacter(gId, uId);
  assert.equal(charEquipped.weapon, 'espada_ferro');

  const statsWithWeapon = isekai.calculateTotalStats(charEquipped);
  assert.equal(statsWithWeapon.atk, 18 + 11); // base + 11 atk from espada_ferro

  // Unequip
  const unequipRes = store.unequipIsekaiItem(gId, uId, 'weapon');
  assert.equal(unequipRes.success, true);
  const charUnequipped = store.getIsekaiCharacter(gId, uId);
  assert.equal(charUnequipped.weapon, null);

  // Level up with XP
  const xpRes = store.addIsekaiXp(gId, uId, 250, warriorClass.growth);
  assert.ok(xpRes.newLevel > 1);
  assert.equal(xpRes.leveledUp, true);
});

test('Isekai Market: safe atomic escrow and purchase', () => {
  const gId = 'test_group_market';
  const sellerId = 'seller_1';
  const buyerId = 'buyer_2';

  const rawDb = require('better-sqlite3')('./data/bot.sqlite');
  rawDb.prepare('DELETE FROM isekai_characters WHERE group_id = ?').run(gId);
  rawDb.prepare('DELETE FROM isekai_inventory WHERE group_id = ?').run(gId);
  rawDb.prepare('DELETE FROM isekai_market WHERE group_id = ?').run(gId);

  store.createIsekaiCharacter(gId, sellerId, 'Vendedor', 'mercador', isekai.CLASSES.guerreiro);
  store.createIsekaiCharacter(gId, buyerId, 'Comprador', 'arqueiro', isekai.CLASSES.arqueiro);

  // Give item to seller and coins to buyer
  store.addIsekaiItem(gId, sellerId, 'pocao_vida_g', 2);
  store.addIsekaiCoins(gId, buyerId, 300);

  // Seller creates offer for 150 coins
  const offerRes = store.createIsekaiMarketOffer(gId, sellerId, 'pocao_vida_g', 1, 150);
  assert.equal(offerRes.success, true);

  const market = store.listIsekaiMarket(gId);
  assert.ok(market.some(o => o.id === offerRes.offerId));

  // Buyer buys offer
  const buyRes = store.buyIsekaiMarketOffer(gId, buyerId, offerRes.offerId);
  assert.equal(buyRes.success, true);

  // Verify buyer got item
  const buyerInv = store.getIsekaiInventory(gId, buyerId);
  assert.ok(buyerInv.some(i => i.item_id === 'pocao_vida_g'));

  // Verify seller got coins
  const sellerChar = store.getIsekaiCharacter(gId, sellerId);
  assert.equal(sellerChar.coins, 100 + 150);
});

test('Isekai Battles: PvE and PvP simulation', () => {
  const pStats = { hp: 120, maxHp: 120, atk: 25, def: 15, agi: 12, crit: 10 };
  const mob = isekai.MONSTERS.slime;

  const pveResult = isekai.simulatePvECombat(pStats, mob);
  assert.ok(typeof pveResult.victory === 'boolean');
  assert.ok(pveResult.rounds >= 1);
  assert.ok(pveResult.logs.length >= 1);

  const p1 = { hp: 100, maxHp: 100, atk: 20, def: 10, agi: 15, crit: 10 };
  const p2 = { hp: 100, maxHp: 100, atk: 20, def: 10, agi: 10, crit: 10 };
  const pvpResult = isekai.simulatePvPCombat('Herói A', 'Herói B', p1, p2);
  assert.ok([1, 2, 0].includes(pvpResult.winner));
  assert.ok(pvpResult.rounds >= 1);
});
