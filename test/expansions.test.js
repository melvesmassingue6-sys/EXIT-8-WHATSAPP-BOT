const test = require('node:test');
const assert = require('node:assert/strict');
const isekai = require('../src/isekai');
const db = require('../src/store');

test('Classes and Equipment Expansions', () => {
  assert.equal(Object.keys(isekai.CLASSES).length >= 11, true, 'At least 11 classes exist');
  assert.ok(isekai.CLASSES.necromante, 'Necromante exists');
  assert.ok(isekai.CLASSES.monge, 'Monge exists');
  assert.ok(isekai.CLASSES.bardo, 'Bardo exists');
  assert.ok(isekai.CLASSES.druida, 'Druida exists');
  assert.ok(isekai.CLASSES.cavaleiro_runico, 'Cavaleiro Runico exists');

  assert.ok(isekai.ITEMS.cajado_necromante, 'Cajado Necromante exists');
  assert.ok(isekai.ITEMS.manoplas_monge, 'Manoplas Monge exists');
  assert.ok(isekai.ITEMS.alaude_bardo, 'Alaude Bardo exists');
  assert.ok(isekai.ITEMS.totem_druida, 'Totem Druida exists');
  assert.ok(isekai.ITEMS.espada_runica_cavaleiro, 'Espada Cavaleiro exists');
});

test('The 8 Dungeons (100 and 200 floors) and Drops', () => {
  const dKeys = Object.keys(isekai.DUNGEONS);
  assert.equal(dKeys.length, 8, '8 Dungeons exist');
  assert.ok(isekai.DUNGEONS.torre_eclipse, 'Torre do Eclipse exists');
  assert.ok(isekai.DUNGEONS.abismo_dragao, 'Abismo do Dragao exists');
  assert.ok(isekai.DUNGEONS.necropole_almas, 'Necropole das Almas exists');
  assert.ok(isekai.DUNGEONS.labirinto_valhalla, 'Labirinto Valhalla exists');
  assert.ok(isekai.DUNGEONS.templo_apocalipse, 'Templo do Apocalipse exists');
  assert.ok(isekai.DUNGEONS.abismo_vazio, 'Abismo do Vazio exists');
  assert.ok(isekai.DUNGEONS.fortaleza_titas, 'Fortaleza dos Titas exists');
  assert.ok(isekai.DUNGEONS.purgatorio_trevas, 'Purgatorio das Trevas exists');

  // Dungeons 1..4 have 100 floors
  assert.equal(isekai.DUNGEONS.torre_eclipse.maxFloors, 100);
  assert.equal(isekai.DUNGEONS.abismo_dragao.maxFloors, 100);
  assert.equal(isekai.DUNGEONS.necropole_almas.maxFloors, 100);
  assert.equal(isekai.DUNGEONS.labirinto_valhalla.maxFloors, 100);

  // Dungeons 5..8 have 200 floors
  assert.equal(isekai.DUNGEONS.templo_apocalipse.maxFloors, 200);
  assert.equal(isekai.DUNGEONS.abismo_vazio.maxFloors, 200);
  assert.equal(isekai.DUNGEONS.fortaleza_titas.maxFloors, 200);
  assert.equal(isekai.DUNGEONS.purgatorio_trevas.maxFloors, 200);

  // Floor 100 boss in Dungeon 1
  const f100 = isekai.getDungeonFloorInfo('torre_eclipse', 100);
  assert.equal(f100.isBoss, true);
  assert.equal(f100.isFinal, true);
  assert.ok(f100.enemy.name.includes('Eclipse'));

  // Floor 200 boss in Dungeon 5
  const f200 = isekai.getDungeonFloorInfo('templo_apocalipse', 200);
  assert.equal(f200.isBoss, true);
  assert.equal(f200.isFinal, true);
  assert.ok(f200.enemy.name.includes('Juízo Final') || f200.enemy.name.includes('Arauto'));

  // Procedural boss in Dungeon 5 at floor 50
  const f50 = isekai.getDungeonFloorInfo('templo_apocalipse', 50);
  assert.equal(f50.isBoss, true);
  assert.equal(f50.isFinal, false);
});

test('Masmorra Infinita scaling and top ranking', () => {
  const f50 = isekai.getInfiniteFloorInfo(50);
  const f110 = isekai.getInfiniteFloorInfo(110);

  assert.equal(f50.isBoss, true);
  assert.ok(f50.xp < 200, 'Low XP before floor 100');
  assert.ok(f110.xp > 3000, 'Massive XP after floor 100');
  assert.ok(f110.enemy.hp > 10000, 'Extreme difficulty after floor 100');

  const testGroup = 'test_group_inf_' + Date.now();
  const testUser = 'test_user_inf_' + Date.now();
  db.setInfiniteDungeonProgress(testGroup, testUser, 105, 105);
  const prog = db.getInfiniteDungeonProgress(testGroup, testUser);
  assert.equal(prog.current_floor, 105);
  assert.equal(prog.highest_floor, 105);

  const top = db.getTopInfiniteDungeon(testGroup, 5);
  assert.ok(top.length > 0);
  assert.equal(top[0].user_id, testUser);
  assert.equal(top[0].highest_floor, 105);
});

test('Fleeing rules in Dungeons', () => {
  // Boss floor cannot flee
  assert.equal(isekai.canFleeFromDungeon('torre_eclipse', 10).canFlee, false);
  assert.equal(isekai.canFleeFromDungeon('torre_eclipse', 20).canFlee, false);

  // Normal middle floors can flee
  assert.equal(isekai.canFleeFromDungeon('torre_eclipse', 35).canFlee, true);

  // High floors cannot flee (70+ in 100 floor dg, 150+ in 200 floor dg, 100+ in infinite)
  assert.equal(isekai.canFleeFromDungeon('torre_eclipse', 75).canFlee, false);
  assert.equal(isekai.canFleeFromDungeon('templo_apocalipse', 160).canFlee, false);
  assert.equal(isekai.canFleeFromDungeon('infinita', 105).canFlee, false);
  assert.equal(isekai.canFleeFromDungeon('infinita', 55).canFlee, true);
});

test('Supreme Monsters and Gating', () => {
  assert.equal(isekai.MONSTERS.leviata.supreme, true);
  assert.equal(isekai.MONSTERS.fenix_sombria.supreme, true);
  assert.equal(isekai.MONSTERS.colosso_runico.supreme, true);
  assert.equal(isekai.MONSTERS.imperador_vazio.supreme, true);
  assert.equal(isekai.MONSTERS.deus_caos.supreme, true);
  assert.equal(isekai.MONSTERS.slime.supreme, undefined);
});

test('Adventurer and Hero/Villain Rankings with Dungeon Progression', () => {
  assert.equal(isekai.ADVENTURER_RANKS.length, 8);
  assert.equal(isekai.ADVENTURER_RANKS[7].rank, 'Lendário');

  const heroInfo = isekai.getHeroVillainRankInfo('heroi', null);
  assert.equal(heroInfo.next.name, 'Herói Iniciante');

  const villainInfo = isekai.getHeroVillainRankInfo('vilao', 'Vilão Renegado');
  assert.equal(villainInfo.current.tier, 1);
  assert.equal(villainInfo.next.name, 'Vilão Tirano das Trevas');

  const testGroup = 'test_group_hv_' + Date.now();
  const testUser = 'test_user_hv_' + Date.now();
  db.createIsekaiCharacter(testGroup, testUser, 'GuerreiroHV', 'guerreiro', isekai.CLASSES.guerreiro);

  db.setDestinyPath(testGroup, testUser, 'heroi', 1);
  db.incrementDungeonStats(testGroup, testUser, 15, 3);

  const char = db.getIsekaiCharacter(testGroup, testUser);
  assert.equal(char.destiny_path, 'heroi');
  assert.equal(char.hero_villain_rank, 1);
  const hv = isekai.getHeroVillainRankInfo(char.destiny_path, char.hero_villain_rank);
  assert.equal(hv.current.name, 'Herói Iniciante');
  assert.equal(char.dungeon_floors_cleared, 15);
  assert.equal(char.dungeon_boss_kills, 3);

  // Stat calculation perks for Hero
  const stats = isekai.calculateTotalStats(char);
  assert.ok(stats.maxHp > char.max_hp, 'Hero path gives HP bonus');
});

test('Blacklist/Blocking Chats (Drop O(1))', () => {
  const blockedGroup = 'blocked_group_test@g.us';
  db.blockChat(blockedGroup, 'group');
  assert.equal(db.isChatBlocked(blockedGroup), true);
  // Even if restrict_groups is 0 (open to all groups), blocked group returns false!
  db.setBotSetting('restrict_groups', '0');
  assert.equal(db.isChatAllowed(blockedGroup, true), false);

  db.unblockChat(blockedGroup);
  assert.equal(db.isChatBlocked(blockedGroup), false);
  assert.equal(db.isChatAllowed(blockedGroup, true), true);
});

test('Owner and respective menus contain operational commands', () => {
  const fs = require('fs');
  const path = require('path');
  const indexSrc = fs.readFileSync(path.join(__dirname, '../src/index.js'), 'utf8');

  // Owner menu commands
  assert.ok(indexSrc.includes('botpv on|off'), 'botpv in owner menu');
  assert.ok(indexSrc.includes('botrestrito on|off'), 'botrestrito in owner menu');
  assert.ok(indexSrc.includes('botpermitir'), 'botpermitir in owner menu');
  assert.ok(indexSrc.includes('botbloquear'), 'botbloquear in owner menu');
  assert.ok(indexSrc.includes('botdesbloquear'), 'botdesbloquear in owner menu');
  assert.ok(indexSrc.includes('botchats'), 'botchats in owner menu');

  // User avatar & top commands in menus
  assert.ok(indexSrc.includes('setfoto'), 'setfoto in menu');
  assert.ok(indexSrc.includes('topcomandos'), 'topcomandos in menu');
});
