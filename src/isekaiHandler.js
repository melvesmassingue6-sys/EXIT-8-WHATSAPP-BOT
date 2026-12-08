// src/isekaiHandler.js - Gestão e Execução de Comandos do Modo Isekai RPG
const path = require('path');
const fs = require('fs');
const { MessageMedia } = require('whatsapp-web.js');
const db = require('./store');
const isekai = require('./isekai');

function digits(id) {
  return String(id || '').replace(/\D/g, '');
}

let cachedIsekaiBannerMedia = null;
function getIsekaiBannerMedia() {
  if (cachedIsekaiBannerMedia) return cachedIsekaiBannerMedia;
  const optPath = path.join(__dirname, '..', 'assets', 'isekai-banner-optimized.jpg');
  const rawPath = path.join(__dirname, '..', 'assets', 'isekai-banner.jpg');
  const imagePath = fs.existsSync(optPath) ? optPath : (fs.existsSync(rawPath) ? rawPath : null);

  if (imagePath) {
    try {
      cachedIsekaiBannerMedia = MessageMedia.fromFilePath(imagePath);
      return cachedIsekaiBannerMedia;
    } catch (err) {
      console.warn('[ISEKAI] Falha ao carregar banner isekai:', err.message);
    }
  }
  return null;
}

function makeProgressBar(current, max, length = 10, fillChar = '🟩', emptyChar = '🟥') {
  if (max <= 0) return fillChar.repeat(length);
  const ratio = Math.max(0, Math.min(1, current / max));
  const filled = Math.round(ratio * length);
  return fillChar.repeat(filled) + emptyChar.repeat(length - filled);
}

function formatIsekaiMenuText(prefix = '!') {
  const readMore = String.fromCharCode(8206).repeat(4001);
  return [
    '⚔️ *EXIT 8 — MODO ISEKAI RPG* 🛡️',
    '━━━━━━━━━━━━━━━━━━━━',
    readMore,
    '',
    '👤 *HERÓI & PROGRESSÃO*',
    '▫️ *' + prefix + 'irpg [classe] [nome]* `[!criarheroi]`',
    '▫️ *' + prefix + 'heroi* `[!ficha, !char]`',
    '▫️ *' + prefix + 'subirnivel [qtd|auto]* `[!upar, !evoluir]`',
    '▫️ *' + prefix + 'up [slot] [níveis]* `[!upgrade, !melhorar]`',
    '▫️ *' + prefix + 'setfotoheroi* `[!isetfoto, !fotoheroi]`',
    '▫️ *' + prefix + 'stats*',
    '▫️ *' + prefix + 'iinv* `[!itens]`',
    '▫️ *' + prefix + 'eq*',
    '▫️ *' + prefix + 'cls*',
    '▫️ *' + prefix + 'xp*',
    '',
    '🏰 *VILA & EXPLORAÇÃO*',
    '▫️ *' + prefix + 'vil*',
    '▫️ *' + prefix + 'loj*',
    '▫️ *' + prefix + 'icomprar <item>*',
    '▫️ *' + prefix + 'ivender <item>*',
    '▫️ *' + prefix + 'equi <item>*',
    '▫️ *' + prefix + 'uneq <slot>*',
    '▫️ *' + prefix + 'iusar <item>*',
    '▫️ *' + prefix + 'cura* `[!pousada]`',
    '',
    '📜 *GUILDA & DESTINOS*',
    '▫️ *' + prefix + 'registrarguilda*',
    '▫️ *' + prefix + 'subirrank* `[!promover]`',
    '▫️ *' + prefix + 'caminho <heroi|vilao>*',
    '▫️ *' + prefix + 'rankav* `[!ranks]`',
    '▫️ *' + prefix + 'gui* `[!mis]`',
    '▫️ *' + prefix + 'ace <id>*',
    '',
    '🌋 *DUNGEONS & EXPEDIÇÕES*',
    '▫️ *' + prefix + 'dungeons* `[!dg]`',
    '▫️ *' + prefix + 'dungeon solo <1..8> [andares|auto]*',
    '▫️ *' + prefix + 'dungeon inf [andares|auto]* `[!dg inf]`',
    '▫️ *' + prefix + 'topdg* `[!topdungeon]`',
    '▫️ *' + prefix + 'fugir <1..8|inf>*',
    '▫️ *' + prefix + 'party*',
    '▫️ *' + prefix + 'raid <1..8>*',
    '▫️ *' + prefix + 'entrarraid*',
    '▫️ *' + prefix + 'iniciarraid*',
    '',
    '🗡️ *COMBATE & DUELOS*',
    '▫️ *' + prefix + 'mob*',
    '▫️ *' + prefix + 'lutar <id_mob>*',
    '▫️ *' + prefix + 'duelo @jogador [aposta]* `[!du]`',
    '▫️ *' + prefix + 'sim* `[!aceitar]`',
    '▫️ *' + prefix + 'nao* `[!recusar]`',
    '',
    '🏪 *MERCADO ENTRE JOGADORES*',
    '▫️ *' + prefix + 'mer* `[!of]`',
    '▫️ *' + prefix + 'anunciaritem <item> <preco>*',
    '▫️ *' + prefix + 'compraritem <id_oferta>*',
    '▫️ *' + prefix + 'cancelaroferta <id_oferta>*',
    '',
    '⚙️ *CONTROLO (ADMINS)*',
    '▫️ *' + prefix + 'isekai on* `[!is+]`',
    '▫️ *' + prefix + 'isekai off* `[!is-]`',
    '▫️ *' + prefix + 'is*',
    '━━━━━━━━━━━━━━━━━━━━',
    '💡 O progresso é isolado e preservado permanentemente.'
  ].join('\n');
}

async function sendIsekaiMenu(msg, client, prefix = '!') {
  const text = formatIsekaiMenuText(prefix);
  const media = getIsekaiBannerMedia();
  if (media) {
    try {
      return await client.sendMessage(msg.from, media, { caption: text });
    } catch (err) {
      console.warn('[ISEKAI] Falha ao enviar menu com banner:', err.message);
    }
  }
  return client.sendMessage(msg.from, text);
}

async function handleIsekaiCommands(msg, cmd, args, client, isAdminFn, replyFn, prefix = '!') {
  const isGroup = msg.from.endsWith('@g.us');
  const groupId = msg.from;
  const senderId = msg.author || msg.from;

  // 1. Comandos de ativação/desativação do Modo Isekai
  if (['is+', 'isekai+', 'ativarisekai'].includes(cmd)) {
    if (!isGroup) return replyFn(msg, 'ℹ️ O Modo Isekai só pode ser ativado dentro de grupos.');
    const { isGroupAdminOrBotOwner } = require('./userCommandsHandler');
    const hasAdmin = await isGroupAdminOrBotOwner(msg, client, isAdminFn);
    if (!hasAdmin) return replyFn(msg, '⛔ Apenas administradores do grupo ou o dono do bot podem ativar o Modo Isekai.');

    db.setIsekaiEnabled(groupId, true);
    db.logIsekaiAudit(groupId, 'mode_enable', senderId, 'Ativou Modo Isekai no grupo');

    await sendIsekaiMenu(msg, client, prefix);
    return replyFn(msg, `🎉 *MODO ISEKAI RPG ATIVADO COM SUCESSO!*\nEste grupo transformou-se num reino de fantasia.\nCria o teu herói com *${prefix}irpg <classe> [nome]* para começar a jornada!`);
  }

  if (['is-', 'isekai-', 'desativarisekai'].includes(cmd)) {
    if (!isGroup) return replyFn(msg, 'ℹ️ O Modo Isekai só pode ser gerido dentro de grupos.');
    const { isGroupAdminOrBotOwner } = require('./userCommandsHandler');
    const hasAdmin = await isGroupAdminOrBotOwner(msg, client, isAdminFn);
    if (!hasAdmin) return replyFn(msg, '⛔ Apenas administradores do grupo ou o dono do bot podem desativar o Modo Isekai.');

    db.setIsekaiEnabled(groupId, false);
    db.logIsekaiAudit(groupId, 'mode_disable', senderId, 'Desativou Modo Isekai no grupo');
    return replyFn(msg, `🛡️ *MODO ISEKAI DESATIVADO*\nO bot regressou ao modo convencional do EXIT 8.\n💡 *Nota:* Todos os heróis, níveis, moedas e itens continuam 100% seguros e guardados para quando o modo for reativado.`);
  }

  if (['is', 'isekaistatus'].includes(cmd)) {
    if (!isGroup) return replyFn(msg, 'ℹ️ Consulta o estado do Isekai diretamente no grupo.');
    const enabled = db.getIsekaiEnabled(groupId);
    return replyFn(msg, `🏰 *ESTADO DO MODO ISEKAI*\n▫️ Grupo: \`${groupId}\`\n▫️ Estado: ${enabled ? '🟢 *ATIVO*' : '🔴 *DESATIVADO*'}\n${enabled ? `Usa *${prefix}mi* para abrir o menu do RPG.` : `Um administrador pode ativá-lo com *${prefix}is+*.`}`);
  }

  // 2. Comandos exclusivos do Modo Isekai RPG (exigem modo ativado)
  // NOTA: 'perfil', 'p', 'inv', 'loja', 'comprar', 'usar' pertencem ao bot normal e NUNCA devem ser interceptados aqui!
  const isekaiCmds = [
    'mi', 'menuisekai', 'isekaimenu',
    'irpg', 'criarheroi', 'heroi', 'herói', 'iperfil', 'ficha', 'char', 'stats', 'istats', 'cls', 'eq', 'iinv', 'invheroi', 'itens', 'ixp',
    'vil', 'loj', 'icomprar', 'ivender', 'equi', 'uneq', 'iusar', 'cura', 'pousada',
    'gui', 'mis', 'ace',
    'mob', 'lutar',
    'mer', 'of', 'anunciaritem', 'compraritem', 'cancelaroferta',
    'du', 'duelo',
    'subirnivel', 'upar', 'evoluir', 'level',
    'up', 'upgrade', 'uparma', 'uparmadura', 'upescudo', 'upcapacete', 'upelmo', 'upbotas', 'upanel', 'upamuleto', 'forjar', 'melhorar', 'melhorararma',
    'dungeons', 'dg', 'dungeon', 'masmorra', 'dungeonsolo', 'topdg', 'topdungeon',
    'raid', 'entrarraid', 'iniciarraid', 'ir',
    'registrarguilda', 'registraventureiro', 'subirrank', 'promover', 'rankaventureiro', 'rankav', 'ranks',
    'caminho', 'escolhercaminho',
    'party', 'iparty',
    'setfotoheroi', 'isetfoto', 'fotoheroi', 'avatarheroi', 'delfotoheroi', 'idelavatar', 'removerfotoheroi'
  ];

  const senderDigits = String(senderId || '').replace(/\D/g, '');
  const hasDuelPending = [...isekai.pendingDuels.values()].some(c =>
    c && (c.targetId === senderId || (senderDigits && String(c.targetId || '').replace(/\D/g, '') === senderDigits))
  );
  const isDuelResponse = ['sim', 'aceitar', 'nao', 'recusar'].includes(cmd) && hasDuelPending;
  const isDuelAction = activeDuels.has(groupId) && ['atacar', 'golpe', 'atk', 'a', 'defender', 'defesa', 'def', 'd', 'magia', 'habilidade', 'skill', 'm', 'item', 'pocao', 'fugir', 'desistir', 'render'].includes(cmd);
  
  // Só intercepta 'entrar' ou 'join' se houver uma Raid de RPG ativamente convocada neste grupo
  const activeRaidForGroup = isekai.activeRaids.get(groupId);
  const hasActiveRaidWaiting = activeRaidForGroup && Date.now() <= activeRaidForGroup.expiresAt;
  const isRaidJoin = ['entrar', 'join'].includes(cmd) && hasActiveRaidWaiting;

  if (!isekaiCmds.includes(cmd) && !isDuelResponse && !isDuelAction && !isRaidJoin) return false;

  if (!isGroup) {
    return replyFn(msg, 'ℹ️ As aventuras do Modo Isekai acontecem exclusivamente dentro dos grupos do WhatsApp.');
  }

  const isEnabled = db.getIsekaiEnabled(groupId);
  if (!isEnabled) {
    return replyFn(msg, `⚠️ *MODO ISEKAI DESATIVADO NESTE GRUPO*\nO RPG está desligado de momento. Um administrador do grupo ou dono do bot pode ativá-lo escrevendo *${prefix}is+*.`);
  }

  // 3. Execução dos Comandos do Isekai RPG
  switch (cmd) {
    case 'mi':
    case 'menuisekai':
    case 'isekaimenu':
      return sendIsekaiMenu(msg, client, prefix);

    case 'irpg':
    case 'criarheroi': {
      const existing = db.getIsekaiCharacter(groupId, senderId);
      if (existing) {
        return replyFn(msg, `⚔️ Já possuis uma personagem ativa neste grupo:\n▫️ Nome: *${existing.name}*\n▫️ Classe: *${isekai.CLASSES[existing.class]?.name || existing.class}* (Nível ${existing.level})\nUsa *${prefix}heroi* para ver a tua ficha.`);
      }

      const chosenClass = String(args[0] || '').toLowerCase().trim();
      const heroName = args.slice(1).join(' ').trim() || (msg._data?.notifyName || 'Aventureiro');

      if (!chosenClass || !isekai.CLASSES[chosenClass]) {
        let text = `📜 *CRIAÇÃO DE PERSONAGEM ISEKAI*\n━━━━━━━━━━━━━━━━━━━━\nEscolhe a tua classe para entrar no mundo:\n\n`;
        for (const [id, c] of Object.entries(isekai.CLASSES)) {
          text += `🔹 *${c.name}* (\`${id}\`)\n   HP: ${c.hp} | MP: ${c.mp} | ATK: ${c.atk} | DEF: ${c.def} | AGI: ${c.agi} | CRIT: ${c.crit}%\n   _${c.desc}_\n\n`;
        }
        text += `━━━━━━━━━━━━━━━━━━━━\nPara criar, escreve:\n*${prefix}irpg <classe> [teu_nome]*\nExemplo: *${prefix}irpg guerreiro Arthur*`;
        return replyFn(msg, text);
      }

      const cData = isekai.CLASSES[chosenClass];
      const created = db.createIsekaiCharacter(groupId, senderId, heroName, chosenClass, cData);
      if (!created.success) {
        return replyFn(msg, `❌ Não foi possível criar a personagem: ${created.reason}`);
      }

      // Conceder itens iniciais de boas-vindas
      db.addIsekaiItem(groupId, senderId, 'adaga_enferrujada', 1);
      db.addIsekaiItem(groupId, senderId, 'pocao_vida_p', 2);
      db.equipIsekaiItem(groupId, senderId, 'weapon', 'adaga_enferrujada');
      db.logIsekaiAudit(groupId, 'char_create', senderId, `Criou heroi ${heroName} classe ${chosenClass}`);

      return replyFn(msg, `✨ *BEM-VINDO AO MUNDO ISEKAI, ${heroName.toUpperCase()}!* ✨\n━━━━━━━━━━━━━━━━━━━━\n▫️ Classe: *${cData.name}*\n▫️ Nível: *1* (0 XP)\n▫️ Vida: *${cData.hp}/${cData.maxHp} HP*\n▫️ Mana: *${cData.mp}/${cData.maxMp} MP*\n▫️ Moedas Iniciais: *100 🪙*\n🎁 *Bónus Inicial:* Recebeste 1x Adaga (equipada) e 2x Poções de Vida no teu inventário!\n━━━━━━━━━━━━━━━━━━━━\nUsa *${prefix}heroi* para ver a tua ficha ou *${prefix}vil* para explorar a vila.`);
    }

    case 'heroi':
    case 'herói':
    case 'iperfil':
    case 'ficha':
    case 'char': {
      const char = db.getIsekaiCharacter(groupId, senderId);
      if (!char) return replyFn(msg, `⚠️ Ainda não tens uma personagem criada neste grupo. Escreve *${prefix}irpg* para criar.`);

      const totalStats = isekai.calculateTotalStats(char);
      const cInfo = isekai.CLASSES[char.class] || {};

      const hpBar = makeProgressBar(totalStats.hp, totalStats.maxHp, 8, '🟩', '🟥');
      const mpBar = makeProgressBar(totalStats.mp, totalStats.maxMp, 8, '🟦', '⬜');

      // Próximo nível: (nivel)^2 * 50
      const nextLevelXp = Math.pow(char.level, 2) * 50;

      const weaponLvl = Math.max(1, Math.min(100, Number(char.weapon_level || 1)));
      const weaponLvlBadge = weaponLvl > 1 ? ` (+Nv. ${weaponLvl}/100)` : ` (Nv. 1/100)`;
      const rawWeaponName = char.weapon && isekai.ITEMS[char.weapon] ? isekai.ITEMS[char.weapon].name : 'Arma Básica';
      const weaponName = `${rawWeaponName}${weaponLvlBadge}`;
      const armorName = char.armor && isekai.ITEMS[char.armor] ? isekai.ITEMS[char.armor].name : 'Nenhuma';
      const shieldName = char.shield && isekai.ITEMS[char.shield] ? isekai.ITEMS[char.shield].name : 'Nenhum';
      const amuletName = char.amulet && isekai.ITEMS[char.amulet] ? isekai.ITEMS[char.amulet].name : 'Nenhum';

      let destinyText = '';
      if (char.destiny_path) {
        const pathIcon = char.destiny_path === 'heroi' ? '🛡️ Herói' : '⚔️ Vilão';
        const hvInfo = isekai.getHeroVillainRankInfo(char.destiny_path, char.hero_villain_rank);
        const rankTitle = hvInfo.current ? hvInfo.current.name : 'Iniciante';
        destinyText = `\n👑 *Caminho Supremo:* ${pathIcon} — *${rankTitle}*\n🏰 *Masmorras:* ${char.dungeon_floors_cleared || 0} andares | 💀 ${char.dungeon_boss_kills || 0} Bosses`;
      }

      let text = `🛡️ *FICHA DE AVENTUREIRO ISEKAI*
━━━━━━━━━━━━━━━━━━━━
👤 *Nome:* ${char.name}
🎖️ *Classe:* ${cInfo.name || char.class}
🏅 *Rank:* ${char.adventurer_rank || 'Aprendiz'} ${char.guild_registered ? '🔰 (Guilda)' : '⚠️ (!registrarguilda)'}${destinyText}
⭐ *Nível:* ${char.level} (XP: ${char.xp}/${nextLevelXp})
🪙 *Moedas:* ${char.coins.toLocaleString('en-US')} moedas

❤️ *Vida:* ${totalStats.hp}/${totalStats.maxHp} [${hpBar}]
🔷 *Mana:* ${totalStats.mp}/${totalStats.maxMp} [${mpBar}]

⚔️ *Ataque:* ${totalStats.atk}
🛡️ *Defesa:* ${totalStats.def}
⚡ *Agilidade:* ${totalStats.agi}
💥 *Crítico:* ${totalStats.crit.toFixed(1)}%

🎒 *EQUIPAMENTO ATUAL:*
🗡️ Arma: ${weaponName}
🥋 Armadura: ${armorName}
🛡️ Escudo: ${shieldName}
💍 Amuleto: ${amuletName}

📊 *HISTÓRICO:*
📜 Missões: ${char.missions_completed} | 🏆 Duelos: ${char.battles_won}V - ${char.battles_lost}D
━━━━━━━━━━━━━━━━━━━━
💡 Usa *${prefix}uparma* para aprimorar arma ou *${prefix}vil* para ir à vila.`;

      // Enviar com a foto do personagem se estiver configurada
      const avatarPath = db.getIsekaiAvatar(groupId, senderId);
      if (avatarPath && fs.existsSync(avatarPath)) {
        try {
          const media = MessageMedia.fromFilePath(avatarPath);
          return await client.sendMessage(msg.from, media, { caption: text });
        } catch {}
      }

      text += `\n📸 *Foto:* Usa *${prefix}setfotoheroi* numa imagem para definir a foto da tua personagem!`;
      return replyFn(msg, text);
    }

    case 'stats': {
      const char = db.getIsekaiCharacter(groupId, senderId);
      if (!char) return replyFn(msg, `⚠️ Ainda não tens uma personagem criada. Usa *${prefix}irpg*.`);
      const total = isekai.calculateTotalStats(char);

      const text = `📊 *DETALHE DOS ATRIBUTOS*
━━━━━━━━━━━━━━━━━━━━
Heroi: *${char.name}* (Nv ${char.level} ${char.class})

▫️ *HP:* ${char.hp} base + ${(total.maxHp - char.max_hp)} itens = *${total.hp}/${total.maxHp} Total*
▫️ *MP:* ${char.mp} base + ${(total.maxMp - char.max_mp)} itens = *${total.mp}/${total.maxMp} Total*
▫️ *ATK:* ${char.atk} base + ${(total.atk - char.atk)} itens = *${total.atk} Total*
▫️ *DEF:* ${char.def} base + ${(total.def - char.def)} itens = *${total.def} Total*
▫️ *AGI:* ${char.agi} base + ${(total.agi - char.agi)} itens = *${total.agi} Total*
▫️ *CRIT:* ${char.crit}% base + ${(total.crit - char.crit).toFixed(1)}% itens = *${total.crit.toFixed(1)}% Total*`;
      return replyFn(msg, text);
    }

    case 'iinv':
    case 'invheroi':
    case 'itens': {
      const inv = db.getIsekaiInventory(groupId, senderId);
      if (!inv.length) return replyFn(msg, `🎒 O teu inventário está vazio. Visita a loja com *${prefix}loj* ou cumpre missões com *${prefix}gui*.`);

      let text = `🎒 *INVENTÁRIO DE ITENS*\n━━━━━━━━━━━━━━━━━━━━\n`;
      inv.forEach((item, idx) => {
        const it = isekai.ITEMS[item.item_id];
        const name = it ? it.name : item.item_id;
        const type = it ? `[${it.rarity} - ${it.type}]` : '';
        text += `${idx + 1}. *${name}* x${item.qty} ${type} (\`${item.item_id}\`)\n`;
      });
      text += `━━━━━━━━━━━━━━━━━━━━\n💡 Equipa com *${prefix}equi <id>* ou usa com *${prefix}usar <id>*.`;
      return replyFn(msg, text);
    }

    case 'eq': {
      const char = db.getIsekaiCharacter(groupId, senderId);
      if (!char) return replyFn(msg, `⚠️ Ainda não tens uma personagem criada. Usa *${prefix}irpg*.`);

      const w = char.weapon ? isekai.ITEMS[char.weapon]?.name || char.weapon : 'Vazio';
      const a = char.armor ? isekai.ITEMS[char.armor]?.name || char.armor : 'Vazio';
      const s = char.shield ? isekai.ITEMS[char.shield]?.name || char.shield : 'Vazio';
      const am = char.amulet ? isekai.ITEMS[char.amulet]?.name || char.amulet : 'Vazio';

      return replyFn(msg, `🗡️ *EQUIPAMENTO COLOCADO*\n━━━━━━━━━━━━━━━━━━━━\n▫️ *Arma:* ${w}\n▫️ *Armadura:* ${a}\n▫️ *Escudo:* ${s}\n▫️ *Amuleto:* ${am}\n━━━━━━━━━━━━━━━━━━━━\n💡 Desequipa com *${prefix}uneq <slot>* (ex: *${prefix}uneq arma*).`);
    }

    case 'cls': {
      let text = `📜 *CLASSES DISPONÍVEIS NO ISEKAI*\n━━━━━━━━━━━━━━━━━━━━\n`;
      for (const [id, c] of Object.entries(isekai.CLASSES)) {
        text += `🔹 *${c.name}* (\`${id}\`)\n   Atributos Iniciais: HP ${c.hp} | MP ${c.mp} | ATK ${c.atk} | DEF ${c.def} | AGI ${c.agi} | CRIT ${c.crit}%\n   _${c.desc}_\n\n`;
      }
      return replyFn(msg, text);
    }

    case 'ixp': {
      const char = db.getIsekaiCharacter(groupId, senderId);
      if (!char) return replyFn(msg, `⚠️ Ainda não tens uma personagem criada. Usa *${prefix}irpg*.`);
      const nextLevelXp = Math.pow(char.level, 2) * 50;
      const rem = Math.max(0, nextLevelXp - char.xp);
      return replyFn(msg, `⭐ *PROGRESSÃO DE NÍVEL*\n▫️ Nível Atual: *${char.level}*\n▫️ XP Acumulado: *${char.xp} XP*\n▫️ Próximo Nível (${char.level + 1}): *${nextLevelXp} XP*\n▫️ Falta: *${rem} XP* (ganha combatendo monstros ou cumprindo missões)`);
    }

    case 'vil': {
      const text = `🏰 *VILA CENTRAL DE ALVORADA* 🏰
━━━━━━━━━━━━━━━━━━━━
Bem-vindo ao coração do reino. O que pretendes visitar?

1️⃣ 🏛️ *Guilda dos Aventureiros* (*${prefix}gui* ou *${prefix}mis*)
   Aceita contratos de caça e missões para ganhar XP, moedas e itens.

2️⃣ ⚒️ *Loja e Ferraria* (*${prefix}loj*)
   Adquire armaduras, armas e poções para a tua sobrevivência.

3️⃣ 🏪 *Mercado da Praça* (*${prefix}mer*)
   Compra e vende itens diretamente com outros aventureiros do grupo.

4️⃣ 🛌 *Pousada da Vila* (*${prefix}cura*)
   Restaura 100% da tua vida e mana por 20 moedas.

5️⃣ 🌲 *Campos Selvagens* (*${prefix}mob*)
   Enfrenta monstros nas florestas e masmorras ao redor da vila.

6️⃣ ⚒️ *Forja Ancestral & Manutenção* (*${prefix}uparma*)
   Aprimora a tua arma do nível 1 ao 100 com bónus de +3 ATK por nível.

7️⃣ 🌋 *Dungeons Lendárias de Guilda* (*${prefix}dungeons* ou *${prefix}raid*)
   Expedições de guilda com 50 andares, bosses épicos e drops das 4 Espadas Lendárias!`;
      return replyFn(msg, text);
    }

    case 'loj': {
      let text = `⚒️ *LOJA DA VILA & BOTICÁRIO*\n━━━━━━━━━━━━━━━━━━━━\n`;
      for (const itemId of isekai.SHOP_ITEMS) {
        const it = isekai.ITEMS[itemId];
        if (!it) continue;
        let statsDesc = '';
        if (it.atk) statsDesc += ` +${it.atk} ATK`;
        if (it.def) statsDesc += ` +${it.def} DEF`;
        if (it.maxHp) statsDesc += ` +${it.maxHp} HP`;
        if (it.healHp) statsDesc += ` Cura ${it.healHp} HP`;
        if (it.healMp) statsDesc += ` Cura ${it.healMp} MP`;
        text += `▫️ *${it.name}* (\`${it.id}\`)\n   Preço: *${it.price} 🪙* | ${it.rarity} [${it.type}]${statsDesc}\n`;
      }
      text += `━━━━━━━━━━━━━━━━━━━━\n`;
      text += `⚡ *AVISO DE ESPADAS LENDÁRIAS:*\n`;
      text += `As 4 Espadas Lendárias NÃO são vendidas na loja! Só podem ser conquistadas nos bosses das Dungeons de Guilda (*${prefix}dungeons*, *${prefix}raid*).\n`;
      text += `━━━━━━━━━━━━━━━━━━━━\nPara comprar: *${prefix}compr <id_item>*\nExemplo: *${prefix}compr pocao_vida_media*`;
      return replyFn(msg, text);
    }

    case 'icomprar': {
      const itemId = String(args[0] || '').toLowerCase().trim();
      if (!itemId || !isekai.ITEMS[itemId]) {
        return replyFn(msg, `Uso: *${prefix}compr <id_item>*\nConsulta a lista de itens disponíveis com *${prefix}loj*.`);
      }

      const it = isekai.ITEMS[itemId];
      if (it.dungeonOnly) {
        return replyFn(msg, `❌ *ESPADA LENDÁRIA EXCLUSIVA!*\nO item *${it.name}* não está à venda em lojas. Só pode ser conquistado em Raids de Dungeons com a tua guilda (*${prefix}raid*)!`);
      }

      if (!isekai.SHOP_ITEMS.includes(itemId)) {
        return replyFn(msg, `❌ O item *${it.name}* não se encontra à venda na loja da vila.`);
      }

      const char = db.getIsekaiCharacter(groupId, senderId);
      if (!char) return replyFn(msg, `⚠️ Cria primeiro a tua personagem com *${prefix}irpg*.`);

      if (char.coins < it.price) {
        return replyFn(msg, `❌ Moedas insuficientes. Precisas de *${it.price} 🪙* e tens apenas *${char.coins} 🪙*.`);
      }

      db.takeIsekaiCoins(groupId, senderId, it.price);
      db.addIsekaiItem(groupId, senderId, itemId, 1);
      return replyFn(msg, `✅ *COMPRA CONCLUÍDA!*\nAdquiriste *${it.name}* por *${it.price} 🪙*.\nO item foi guardado no teu *${prefix}inv*.`);
    }

    case 'ivender': {
      const itemId = String(args[0] || '').toLowerCase().trim();
      const qty = Math.max(1, parseInt(args[1], 10) || 1);
      if (!itemId || !isekai.ITEMS[itemId]) {
        return replyFn(msg, `Uso: *${prefix}vender <id_item> [quantidade]*\nConsulta os teus itens com *${prefix}inv*.`);
      }

      const it = isekai.ITEMS[itemId];
      const inv = db.getIsekaiInventory(groupId, senderId);
      const userItem = inv.find(i => i.item_id === itemId);

      if (!userItem || userItem.qty < qty) {
        return replyFn(msg, `❌ Não possuis ${qty}x de *${it.name}* no inventário.`);
      }

      const totalEarned = (it.sellPrice || 10) * qty;
      db.removeIsekaiItem(groupId, senderId, itemId, qty);
      db.addIsekaiCoins(groupId, senderId, totalEarned);
      return replyFn(msg, `💰 *VENDA REALIZADA!*\nVendeste ${qty}x *${it.name}* ao comerciante por *${totalEarned} 🪙*.`);
    }

    case 'equi': {
      const itemId = String(args[0] || '').toLowerCase().trim();
      if (!itemId || !isekai.ITEMS[itemId]) {
        return replyFn(msg, `Uso: *${prefix}equi <id_item>*\nExemplo: *${prefix}equi espada_ferro*`);
      }

      const it = isekai.ITEMS[itemId];
      const allowedSlots = { arma: 'weapon', armadura: 'armor', escudo: 'shield', amuleto: 'amulet' };
      const slot = allowedSlots[it.type];
      if (!slot) return replyFn(msg, `❌ O item *${it.name}* não é um equipamento vestível.`);

      const res = db.equipIsekaiItem(groupId, senderId, slot, itemId);
      if (!res.success) {
        if (res.reason === 'not_in_inventory') return replyFn(msg, `❌ Não tens *${it.name}* no teu inventário.`);
        return replyFn(msg, `❌ Erro ao equipar: ${res.reason}`);
      }

      return replyFn(msg, `⚔️ *ITEM EQUIPADO!*\nColocaste *${it.name}* no slot de *${it.type}*.${res.oldItem ? ` (O item anterior foi guardado no inventário).` : ''}`);
    }

    case 'uneq': {
      const slotInput = String(args[0] || '').toLowerCase().trim();
      const map = { arma: 'weapon', weapon: 'weapon', armadura: 'armor', armor: 'armor', escudo: 'shield', shield: 'shield', amuleto: 'amulet', amulet: 'amulet' };
      const slot = map[slotInput];

      if (!slot) return replyFn(msg, `Uso: *${prefix}uneq <arma|armadura|escudo|amuleto>*`);

      const res = db.unequipIsekaiItem(groupId, senderId, slot);
      if (!res.success) {
        if (res.reason === 'empty_slot') return replyFn(msg, `ℹ️ Não tens nada equipado nesse slot.`);
        return replyFn(msg, `❌ Erro ao desequipar: ${res.reason}`);
      }

      const it = isekai.ITEMS[res.unequipped];
      return replyFn(msg, `🛡️ Desequipaste *${it ? it.name : res.unequipped}*. O item voltou ao inventário.`);
    }

    case 'iusar': {
      const itemId = String(args[0] || '').toLowerCase().trim();
      if (!itemId || !isekai.ITEMS[itemId]) return replyFn(msg, `Uso: *${prefix}usar <id_item>*\nExemplo: *${prefix}usar pocao_vida_p*`);

      const it = isekai.ITEMS[itemId];
      if (it.type !== 'consumivel') return replyFn(msg, `❌ O item *${it.name}* não é um consumível.`);

      const char = db.getIsekaiCharacter(groupId, senderId);
      if (!char) return replyFn(msg, `⚠️ Cria primeiro a tua personagem.`);

      const removed = db.removeIsekaiItem(groupId, senderId, itemId, 1);
      if (!removed) return replyFn(msg, `❌ Não tens *${it.name}* no inventário.`);

      let effectDesc = '';
      if (it.healHp) {
        const newHp = Math.min(char.max_hp, char.hp + it.healHp);
        db.updateIsekaiCharacter(groupId, senderId, { hp: newHp });
        effectDesc += `Restaurou *+${it.healHp} HP* (Vida: ${newHp}/${char.max_hp}). `;
      }
      if (it.healMp) {
        const newMp = Math.min(char.max_mp, char.mp + it.healMp);
        db.updateIsekaiCharacter(groupId, senderId, { mp: newMp });
        effectDesc += `Restaurou *+${it.healMp} MP* (Mana: ${newMp}/${char.max_mp}). `;
      }

      return replyFn(msg, `✨ Usaste *${it.name}*! ${effectDesc}`);
    }

    case 'cura':
    case 'pousada': {
      const char = db.getIsekaiCharacter(groupId, senderId);
      if (!char) return replyFn(msg, `⚠️ Cria primeiro a tua personagem.`);

      const cost = 20;
      if (char.coins < cost) return replyFn(msg, `❌ Precisas de *${cost} 🪙* para descansar na pousada.`);

      db.takeIsekaiCoins(groupId, senderId, cost);
      db.updateIsekaiCharacter(groupId, senderId, { hp: char.max_hp, mp: char.max_mp });
      return replyFn(msg, `🛌 *NOITE NA POUSADA*\nDescansaste confortavelmente na estalagem por *${cost} 🪙*.\nA tua Vida e Mana foram restauradas a 100%! (${char.max_hp} HP / ${char.max_mp} MP).`);
    }

    case 'gui':
    case 'mis': {
      const char = db.getIsekaiCharacter(groupId, senderId);
      const playerLevel = char ? char.level : 1;
      const playerRank = char?.adventurer_rank || 'Aprendiz';
      const playerRankInfo = isekai.getAdventurerRankInfo(playerRank);

      let text = `📜 *QUADRO DE MISSÕES DA GUILDA DE AVENTUREIROS*\n━━━━━━━━━━━━━━━━━━━━\n`;
      text += `👤 Aventureiro: *${char?.name || 'Visitante'}* | Patente: *${playerRank}* (Nv. ${playerLevel})\n\n`;

      for (const [id, q] of Object.entries(isekai.QUESTS)) {
        const reqRankInfo = q.rankReq ? isekai.getAdventurerRankInfo(q.rankReq) : null;
        const levelOk = playerLevel >= q.level;
        const rankOk = !reqRankInfo || playerRankInfo.index >= reqRankInfo.index;

        let statusTag = '✅ Disponível';
        if (!levelOk) statusTag = `🔒 Nível ${q.level}`;
        else if (!rankOk) statusTag = `🎖️ Requer Rank ${q.rankReq}`;

        const dropDesc = q.drop && isekai.ITEMS[q.drop] ? ` + 1x ${isekai.ITEMS[q.drop].name}` : '';
        const rankTag = q.rankReq ? ` [${q.rankReq}]` : '';
        text += `▫️ *${q.name}* (\`${id}\`)${rankTag} — *${statusTag}*\n   ${q.desc}\n   Recompensa: *+${q.xp} XP* | *+${q.coins} 🪙*${dropDesc}\n\n`;
      }
      text += `━━━━━━━━━━━━━━━━━━━━\n▫️ Aceitar missão: *${prefix}ace <id_missao>*\n▫️ Registo na Guilda: *${prefix}registrarguilda*\n▫️ Promoção de Patente: *${prefix}subirrank*`;
      return replyFn(msg, text);
    }

    case 'ace': {
      const questId = String(args[0] || '').toLowerCase().trim();
      const q = isekai.QUESTS[questId];
      if (!q) return replyFn(msg, `Uso: *${prefix}ace <id_missao>*\nConsulta as missões em *${prefix}gui*.`);

      const char = db.getIsekaiCharacter(groupId, senderId);
      if (!char) return replyFn(msg, `⚠️ Cria primeiro a tua personagem com *${prefix}irpg*.`);

      if (!char.guild_registered) {
        return replyFn(msg, `⚠️ Precisas de te registar na Guilda de Aventureiros primeiro para aceitar missões oficiais!\nEscreve *${prefix}registrarguilda* para receberes a tua licença.`);
      }

      if (char.level < q.level) {
        return replyFn(msg, `🔒 Nível insuficiente. Esta missão exige *Nível ${q.level}* (teu nível: ${char.level}).`);
      }

      if (q.rankReq) {
        const curRankInfo = isekai.getAdventurerRankInfo(char.adventurer_rank || 'Aprendiz');
        const reqRankInfo = isekai.getAdventurerRankInfo(q.rankReq);
        if (curRankInfo.index < reqRankInfo.index) {
          return replyFn(msg, `🎖️ Patente insuficiente! Esta missão exige patente *${q.rankReq}* (tua patente: *${char.adventurer_rank || 'Aprendiz'}*).\nUsa *${prefix}subirrank* para promoveres a tua licença.`);
        }
      }

      const cdKey = `${groupId}:${senderId}:${questId}`;
      const lastCompleted = isekai.questCooldowns.get(cdKey) || 0;
      const cooldownMs = (q.cdMinutes || 15) * 60 * 1000;
      const now = Date.now();
      if (now - lastCompleted < cooldownMs) {
        const remMins = Math.ceil((cooldownMs - (now - lastCompleted)) / 60000);
        return replyFn(msg, `⏳ Estás em tempo de espera para esta missão. Podes repeti-la em *${remMins} minuto(s)*.`);
      }

      // Concluir missão
      isekai.questCooldowns.set(cdKey, now);
      db.addIsekaiCoins(groupId, senderId, q.coins);
      if (q.drop) db.addIsekaiItem(groupId, senderId, q.drop, 1);

      const growth = isekai.CLASSES[char.class]?.growth;
      const xpRes = db.addIsekaiXp(groupId, senderId, q.xp, growth);
      db.updateIsekaiCharacter(groupId, senderId, { missions_completed: char.missions_completed + 1 });
      db.logIsekaiAudit(groupId, 'quest_complete', senderId, `Concluiu missao ${questId}`);

      const levelUpMsg = xpRes.leveledUp ? `\n\n🎉 *PARABÉNS! SUBISTE PARA O NÍVEL ${xpRes.newLevel}!* Os teus atributos aumentaram!` : '';
      const dropMsg = q.drop && isekai.ITEMS[q.drop] ? `\n🎁 Item Obtido: *${isekai.ITEMS[q.drop].name}*` : '';

      return replyFn(msg, `🏆 *MISSÃO CONCLUÍDA COM SUCESSO!*\nMissão: *${q.name}*\n▫️ Recompensas: *+${q.xp} XP* e *+${q.coins} 🪙*${dropMsg}${levelUpMsg}`);
    }

    case 'mob': {
      const char = db.getIsekaiCharacter(groupId, senderId);
      const isSupremeUnlocked = Boolean(char && char.initial_mobs_cleared);

      let text = `🌲 *MONSTROS DA REGIÃO (PVE)*\n━━━━━━━━━━━━━━━━━━━━\n`;
      text += `Enfrenta criaturas para ganhar experiência, moedas e itens raros!\n\n`;

      for (const [id, m] of Object.entries(isekai.MONSTERS)) {
        if (m.supreme && !isSupremeUnlocked) continue;
        const supremeTag = m.supreme ? ' ⚡ *[SUPREMO]*' : '';
        text += `▫️ *${m.name}* (\`${id}\`)${supremeTag}\n   Nível: ${m.level} | HP: ${m.hp} | ATK: ${m.atk} | DEF: ${m.def}\n   Recompensa: *+${m.xp} XP* + *${m.coins} 🪙*\n\n`;
      }

      if (!isSupremeUnlocked) {
        text += `━━━━━━━━━━━━━━━━━━━━\n🔒 *MONSTROS SUPREMOS:* Bloqueados!\nDerrota o *Arqui-Demónio do Abismo* (\`${prefix}lutar arqui_demonio\`) para despertar as feras supremas do reino!\n`;
      }

      text += `━━━━━━━━━━━━━━━━━━━━\nPara combater: *${prefix}lutar <id_mob>*\nExemplo: *${prefix}lutar slime*`;
      return replyFn(msg, text);
    }

    case 'lutar': {
      const mobId = String(args[0] || '').toLowerCase().trim();
      const mob = isekai.MONSTERS[mobId];
      if (!mob) return replyFn(msg, `Uso: *${prefix}lutar <id_mob>*\nConsulta os monstros com *${prefix}mob*.`);

      const char = db.getIsekaiCharacter(groupId, senderId);
      if (!char) return replyFn(msg, `⚠️ Cria primeiro a tua personagem com *${prefix}irpg*.`);

      if (mob.supreme && !char.initial_mobs_cleared) {
        return replyFn(msg, `🔒 *MONSTRO SUPREMO BLOQUEADO!*\nPrecisas de derrotar todos os monstros da lista inicial primeiro (vence o *Arqui-Demónio do Abismo* com *${prefix}lutar arqui_demonio*) para desbloquear o combate contra feras supremas!`);
      }

      if (char.hp <= 10) {
        return replyFn(msg, `⚠️ A tua vida está demasiado baixa (${char.hp}/${char.max_hp} HP). Descansa na pousada com *${prefix}cura* ou bebe uma poção antes de lutar!`);
      }

      if (char.mp < 10) {
        return replyFn(msg, `⚠️ A tua mana está esgotada (${char.mp}/${char.max_mp} MP). O combate gasta energia arcana e física! Descansa na pousada com *${prefix}cura* ou usa um elixir (*${prefix}usar pocao_mana*) antes de lutar!`);
      }

      const totalStats = isekai.calculateTotalStats(char);
      const combat = isekai.simulatePvECombat(totalStats, mob);

      // Atualiza vida e mana do jogador na base de dados (batalhas consomem HP e MP)
      db.updateIsekaiCharacter(groupId, senderId, {
        hp: combat.playerHpRemaining,
        mp: combat.playerMpRemaining
      });

      let resultText = `⚔️ *RELATÓRIO DE BATALHA PVE*\n`;
      resultText += `Heroi: *${char.name}* VS *${mob.name}*\n━━━━━━━━━━━━━━━━━━━━\n`;
      resultText += combat.logs.join('\n') + '\n━━━━━━━━━━━━━━━━━━━━\n';

      if (combat.victory) {
        const growth = isekai.CLASSES[char.class]?.growth;
        const xpRes = db.addIsekaiXp(groupId, senderId, combat.xpGained, growth);
        db.addIsekaiCoins(groupId, senderId, combat.coinsGained);

        for (const drop of combat.dropsWon) {
          db.addIsekaiItem(groupId, senderId, drop, 1);
        }

        const dropMsg = combat.dropsWon.length
          ? `\n🎁 Drops: ${combat.dropsWon.map(d => isekai.ITEMS[d]?.name || d).join(', ')}`
          : '';
        const lvlMsg = xpRes.leveledUp ? `\n🎉 *SUBISTE PARA O NÍVEL ${xpRes.newLevel}!*` : '';

        resultText += `🏆 *VITÓRIA GLORIOSA!*\n`;
        resultText += `▫️ HP: *${combat.playerHpRemaining}/${totalStats.maxHp}* | MP: *${combat.playerMpRemaining}/${totalStats.maxMp}* (-${combat.mpCost} MP)\n`;
        resultText += `▫️ Recompensa: *+${combat.xpGained} XP* | *+${combat.coinsGained} 🪙*${dropMsg}${lvlMsg}`;

        if (mobId === 'arqui_demonio' && !char.initial_mobs_cleared) {
          db.updateIsekaiCharacter(groupId, senderId, { initial_mobs_cleared: 1 });
          resultText += `\n\n🌟 *DESPERTAR DOS MONSTROS SUPREMOS!*\nDerrotaste o Arqui-Demónio e conquistaste a lista inicial de monstros!\nAs 5 feras supremas ancestrais despertaram no reino! Consulta em *${prefix}mob*!`;
        }
      } else {
        resultText += `💀 *FOSTE DERROTADO!*\n`;
        resultText += `A fera venceu-te. Foste resgatado para a vila com 0 HP e exausto.\nUsa *${prefix}cura* na pousada para recuperares as forças!`;
      }

      return replyFn(msg, resultText);
    }

    case 'mer':
    case 'of': {
      const offers = db.listIsekaiMarket(groupId);
      if (!offers.length) {
        return replyFn(msg, `🏪 O mercado está vazio de momento.\nColoca um item à venda com *${prefix}anunciaritem <id_item> <preco>*.`);
      }

      let text = `🏪 *MERCADO DA VILA (${offers.length} OFERTAS)*\n━━━━━━━━━━━━━━━━━━━━\n`;
      offers.forEach(o => {
        const it = isekai.ITEMS[o.item_id];
        const name = it ? it.name : o.item_id;
        const sellerDigits = String(o.seller_id).replace(/\D/g, '').slice(-4);
        text += `🔹 Oferta *#${o.id}*: *${o.qty}x ${name}*\n   Preço: *${o.price} 🪙* (Vendedor: ...${sellerDigits})\n   Comprar: *${prefix}compraritem ${o.id}*\n\n`;
      });
      text += `━━━━━━━━━━━━━━━━━━━━\n💡 Anuncia itens do teu inventário com *${prefix}anunciaritem*.`;
      return replyFn(msg, text);
    }

    case 'anunciaritem': {
      const itemId = String(args[0] || '').toLowerCase().trim();
      const price = parseInt(args[1], 10);
      const qty = parseInt(args[2], 10) || 1;

      if (!itemId || !price || price <= 0) {
        return replyFn(msg, `Uso: *${prefix}anunciaritem <id_item> <preco> [quantidade]*\nExemplo: *${prefix}anunciaritem pocao_vida_g 120*`);
      }

      const res = db.createIsekaiMarketOffer(groupId, senderId, itemId, qty, price);
      if (!res.success) {
        if (res.reason === 'insufficient_items') return replyFn(msg, `❌ Não tens este item (ou quantidade) suficiente no teu inventário.`);
        return replyFn(msg, `❌ Erro ao criar oferta: ${res.reason}`);
      }

      const it = isekai.ITEMS[itemId];
      return replyFn(msg, `✅ *ITEM COLOCADO À VENDA!*\nOferta *#${res.offerId}* criada: *${qty}x ${it ? it.name : itemId}* por *${price} 🪙*.\nOutros jogadores podem comprar com *${prefix}compraritem ${res.offerId}*.`);
    }

    case 'compraritem': {
      const offerId = parseInt(args[0], 10);
      if (!offerId) return replyFn(msg, `Uso: *${prefix}compraritem <id_oferta>*\nConsulta as ofertas com *${prefix}mer*.`);

      const res = db.buyIsekaiMarketOffer(groupId, senderId, offerId);
      if (!res.success) {
        if (res.reason === 'offer_not_found') return replyFn(msg, `❌ Oferta não encontrada ou já vendida.`);
        if (res.reason === 'cannot_buy_own') return replyFn(msg, `❌ Não podes comprar a tua própria oferta.`);
        if (res.reason === 'insufficient_coins') return replyFn(msg, `❌ Não tens moedas suficientes para comprar esta oferta.`);
        return replyFn(msg, `❌ Falha na transação: ${res.reason}`);
      }

      const it = isekai.ITEMS[res.item_id];
      return replyFn(msg, `🎉 *COMPRA CONCLUÍDA!*\nCompraste *${res.qty}x ${it ? it.name : res.item_id}* por *${res.price} 🪙*.\nO item foi transferido para o teu inventário e as moedas para o vendedor.`);
    }

    case 'cancelaroferta': {
      const offerId = parseInt(args[0], 10);
      if (!offerId) return replyFn(msg, `Uso: *${prefix}cancelaroferta <id_oferta>*`);

      const res = db.cancelIsekaiMarketOffer(groupId, senderId, offerId);
      if (!res.success) return replyFn(msg, `❌ Não foi possível cancelar a oferta (não encontrada ou já vendida).`);

      const it = isekai.ITEMS[res.item_id];
      return replyFn(msg, `🗑️ Oferta cancelada. O item *${it ? it.name : res.item_id}* foi devolvido ao teu inventário.`);
    }

    // ═══ SISTEMA DE DUELOS PVP INTERATIVO COM DADOS D10 & APOSTAS ═══
    // ═══ SISTEMA DE DUELOS PVP INTERATIVO COM DADOS D10 & APOSTAS CORRIGIDAS ═══
    case 'du':
    case 'duelo': {
      // Se o utilizador escreveu !duelo aceitar / !duelo sim / !duelo recusar / !duelo nao
      const subAction = String(args[0] || '').toLowerCase().trim();
      if (['aceitar', 'sim'].includes(subAction)) {
        return handleDuelAccept(msg, groupId, senderId, replyFn);
      }
      if (['recusar', 'nao'].includes(subAction)) {
        return handleDuelRefuse(msg, groupId, senderId, replyFn);
      }

      // Identificar o alvo do desafio (por menção ou por resposta a mensagem citada)
      let mentioned = (msg.mentionedIds || [])[0];
      if (!mentioned && msg.hasQuotedMsg) {
        try {
          const quoted = await msg.getQuotedMessage();
          if (quoted && (quoted.author || quoted.from)) {
            mentioned = quoted.author || quoted.from;
          }
        } catch {}
      }

      if (!mentioned) {
        return replyFn(msg,
          `⚔️ *ARENA DE DUELOS EXIT 8 (DADOS D10)* ⚔️\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `Desafia outro herói e aposta Moedas, XP ou Equipamentos!\n\n` +
          `📖 *Como desafiar:*\n` +
          `▫️ *${prefix}duelo @jogador <moedas>* ➔ Ex: *${prefix}duelo @jogador 500*\n` +
          `▫️ *${prefix}duelo @jogador <xp> xp* ➔ Ex: *${prefix}duelo @jogador 150 xp*\n` +
          `▫️ *${prefix}duelo @jogador <item>* ➔ Ex: *${prefix}duelo @jogador espada_ferro*\n` +
          `▫️ *${prefix}duelo @jogador* ➔ Duelo de Honra (sem aposta)\n\n` +
          `💡 Podes também responder à mensagem do adversário com *${prefix}duelo [aposta]*!\n` +
          `🎲 O combate é decidido turno a turno com dados D10:\n` +
          `1 = Falha Crítica | 2-3 = Golpe Fraco | 4-7 = Normal | 8-9 = Forte | 10 = Crítico Supremo!`
        );
      }

      if (mentioned === senderId) return replyFn(msg, '❌ Não podes desafiar-te a ti mesmo.');

      const p1 = db.getIsekaiCharacter(groupId, senderId);
      const p2 = db.getIsekaiCharacter(groupId, mentioned);

      if (!p1) return replyFn(msg, `⚠️ Cria primeiro a tua personagem com *${prefix}irpg*.`);
      if (!p2) return replyFn(msg, `⚠️ O jogador desafiado ainda não criou uma personagem Isekai neste grupo.`);

      // FILTRAGEM RIGOROSA DA APOSTA:
      // O número de telefone do adversário NUNCA deve ser interpretado como valor da aposta!
      const targetDigits = String(mentioned || '').replace(/\D/g, '');
      const betArgs = args.filter(a => {
        const clean = a.replace(/[@+]/g, '').trim();
        if (a.startsWith('@')) return false;
        if (targetDigits && (clean === targetDigits || targetDigits.includes(clean))) return false;
        if (clean.length >= 8) return false; // Números com 8+ dígitos são telefones, não apostas
        return true;
      });

      const betStr = betArgs.join(' ').toLowerCase().trim();
      let betType = 'honra';
      let betValue = 0;
      let betItemKey = null;
      let betDesc = '🤝 Duelo de honra (sem aposta)';

      const numMatch = betStr.match(/\b(\d{1,7})\b/); // Até 7 dígitos (9.999.999 moedas)

      if (betStr.includes('xp') && numMatch) {
        betType = 'xp';
        betValue = parseInt(numMatch[1], 10);
        if (p1.xp < betValue) return replyFn(msg, `❌ Não tens XP suficiente para apostar ${betValue.toLocaleString('en-US')} XP (tens ${p1.xp.toLocaleString('en-US')} XP).`);
        if (p2.xp < betValue) return replyFn(msg, `❌ O adversário não possui ${betValue.toLocaleString('en-US')} XP para cobrir esta aposta.`);
        betDesc = `⭐ *${betValue.toLocaleString('en-US')} XP* de cada lado!`;
      } else if (numMatch) {
        betType = 'coins';
        betValue = parseInt(numMatch[1], 10);
        if (p1.coins < betValue) return replyFn(msg, `❌ Não tens moedas suficientes para apostar ${betValue.toLocaleString('en-US')} 🪙 (tens ${p1.coins.toLocaleString('en-US')} 🪙).`);
        if (p2.coins < betValue) return replyFn(msg, `❌ O adversário não possui ${betValue.toLocaleString('en-US')} 🪙 para aceitar esta aposta.`);
        betDesc = `🪙 *${betValue.toLocaleString('en-US')} moedas* de cada lado!`;
      } else {
        const potentialItem = betArgs.find(a => isekai.ITEMS[a] || (a.startsWith('item_') && isekai.ITEMS[a.replace('item_', '')]));
        const actualItemKey = potentialItem ? (isekai.ITEMS[potentialItem] ? potentialItem : potentialItem.replace('item_', '')) : null;
        if (actualItemKey && isekai.ITEMS[actualItemKey]) {
          betType = 'item';
          betItemKey = actualItemKey;
          const inv1 = db.getIsekaiInventory(groupId, senderId);
          const hasIt = inv1.some(i => i.item_id === betItemKey && i.qty > 0);
          if (!hasIt) return replyFn(msg, `❌ Não possuis o item *${isekai.ITEMS[betItemKey].name}* no teu inventário para apostar.`);
          betDesc = `🎁 Item apostado: *${isekai.ITEMS[betItemKey].name}*!`;
        }
      }

      // Guardar o desafio pendente com chaves seguras (por JID e por dígitos)
      const challengeData = {
        groupId,
        challengerId: senderId,
        challengerName: p1.name,
        targetId: mentioned,
        targetDigits,
        targetName: p2.name,
        betType,
        betValue,
        betItemKey,
        betDesc,
        expiresAt: Date.now() + 60000
      };

      isekai.pendingDuels.set(`${groupId}:${mentioned}`, challengeData);
      if (targetDigits) {
        isekai.pendingDuels.set(`${groupId}:${targetDigits}`, challengeData);
      }

      return replyFn(msg,
        `⚔️ *DESAFIO DE DUELO EXIT 8 (D10)!* ⚔️\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `*${p1.name}* desafiou *@${targetDigits || mentioned}* para um confronto na arena!\n` +
        `💰 *Aposta:* ${betDesc}\n` +
        `🎲 Regras: Combate interativo determinado por dados de 10 faces (D10)!\n\n` +
        `Responde no chat para confirmar:\n` +
        `👉 *${prefix}aceitar* ou *${prefix}sim* — Iniciar o combate\n` +
        `👉 *${prefix}recusar* ou *${prefix}nao* — Rejeitar desafio\n` +
        `⏱️ O desafio expira em 60 segundos.`,
        [mentioned]
      );
    }

    case 'sim':
    case 'aceitar': {
      const challenge = getPendingDuelForUser(groupId, senderId);
      if (!challenge) {
        return replyFn(msg, 'ℹ️ Não tens nenhum desafio de duelo pendente neste momento.');
      }
      return handleDuelAccept(msg, groupId, senderId, replyFn);
    }

    case 'nao':
    case 'recusar': {
      const challenge = getPendingDuelForUser(groupId, senderId);
      if (!challenge) {
        return replyFn(msg, 'ℹ️ Não tens nenhum desafio de duelo pendente neste momento.');
      }
      return handleDuelRefuse(msg, groupId, senderId, replyFn);
    }

    // ═══ SISTEMA DE EVOLUÇÃO EM LOTE (UPAR NÍVEIS) ═══
    case 'subirnivel':
    case 'upar':
    case 'evoluir': {
      const char = db.getIsekaiCharacter(groupId, senderId);
      if (!char) return replyFn(msg, `⚠️ Cria primeiro a tua personagem com *${prefix}irpg*.`);

      const currentLvl = char.level;
      if (currentLvl >= 100) {
        return replyFn(msg, `🌟 *NÍVEL MÁXIMO!* A tua personagem já atingiu o nível supremo 100!`);
      }

      const rawArg = args[0];
      if (!rawArg) {
        const nextXp = 50 * Math.pow(currentLvl, 2);
        const xpNeeded = Math.max(0, nextXp - char.xp);
        return replyFn(msg,
          `📈 *SISTEMA DE EVOLUÇÃO — EXIT 8* 📈\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `👤 Herói: *${char.name}* (Classe: *${isekai.CLASSES[char.class]?.name || char.class}*)\n` +
          `⭐ *Nível Atual:* *${currentLvl} / 100*\n` +
          `✨ *XP Total:* *${char.xp.toLocaleString('en-US')}*\n` +
          `🎯 *Próximo Nível (Nv. ${currentLvl + 1}):* Requer ${nextXp.toLocaleString('en-US')} XP (Faltam ${xpNeeded.toLocaleString('en-US')} XP)\n` +
          `❤️ *Ganho de Vida por Nível:* *+500 a +680 HP* por nível!\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `💡 *Como upar vários níveis de uma só vez:*\n` +
          `▫️ *${prefix}upar <quantidade>* ➔ Ex: *${prefix}upar 5* (sobe 5 níveis)\n` +
          `▫️ *${prefix}upar <nível_alvo>* ➔ Ex: *${prefix}upar 50* (avança até ao nível 50)\n` +
          `▫️ *${prefix}subirnivel <n>* — Sinónimo direto`
        );
      }

      const num = parseInt(rawArg, 10);
      if (isNaN(num) || num <= 0) {
        return replyFn(msg, `⚠️ Quantidade inválida. Usa: *${prefix}upar <nível_alvo ou quantidade>*
Exemplo: *${prefix}upar 10* ou *${prefix}upar 50*.`);
      }

      let targetLevel = num;
      if (num < currentLvl && currentLvl + num <= 100) {
        targetLevel = currentLvl + num;
      } else if (num <= currentLvl) {
        return replyFn(msg, `⚠️ O nível alvo (*Nv. ${num}*) deve ser maior que o teu nível atual (*Nv. ${currentLvl}*).`);
      }

      targetLevel = Math.min(100, targetLevel);
      const levelsToGain = targetLevel - currentLvl;
      const growth = isekai.CLASSES[char.class]?.growth || { hp: 500, mp: 15, atk: 5, def: 4, agi: 3, crit: 0.4 };

      const res = db.batchLevelUp(groupId, senderId, targetLevel, growth);
      if (!res.success) {
        return replyFn(msg, `❌ Não foi possível evoluir: ${res.reason}`);
      }

      return replyFn(msg,
        `🎉 *EVOLUÇÃO ÉPICA EM LOTE CONCLUÍDA!* 🎉\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `👤 *${char.name}* subiu de nível com sucesso!\n` +
        `⭐ *Nível:* *${res.oldLevel}* ➔ *${res.newLevel}* (+${res.levelsGained} Níveis!)\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `📈 *PROGRESSÃO DE ATRIBUTOS:*\n` +
        `❤️ *Vida Máxima:* +${res.hpGained.toLocaleString('en-US')} HP (Total: ${res.totalHp.toLocaleString('en-US')} HP)\n` +
        `🔷 *Mana Máxima:* +${res.mpGained} MP (Total: ${res.totalMp} MP)\n` +
        `⚔️ *Ataque:* +${res.atkGained} ATK (Total: ${res.totalAtk})\n` +
        `🛡️ *Defesa:* +${res.defGained} DEF (Total: ${res.totalDef})\n` +
        `💨 *Agilidade:* +${res.agiGained} AGI\n` +
        `💥 *Crítico:* +${res.critGained}% CRIT\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `✨ Vida e Mana totalmente restauradas na evolução!\n` +
        (res.newLevel < 100 ? `💡 Próximo avanço: *${prefix}upar <alvo>*` : `🏆 Atingiste o NÍVEL MÁXIMO 100!`)
      );
    }

    // ═══ FORJA ANCESTRAL & APRIMORAMENTO MULTI-SLOT (ARMAS, ARMADURAS, ANÉIS, ESCUDOS, CAPACETES, BOTAS) ═══
    case 'up':
    case 'upgrade':
    case 'uparma':
    case 'uparmadura':
    case 'upescudo':
    case 'upcapacete':
    case 'upelmo':
    case 'upbotas':
    case 'upanel':
    case 'upamuleto':
    case 'forjar':
    case 'melhorar':
    case 'melhorararma': {
      const char = db.getIsekaiCharacter(groupId, senderId);
      if (!char) return replyFn(msg, `⚠️ Cria primeiro a tua personagem com *${prefix}irpg*.`);

      const slotMap = {
        arma: { key: 'weapon', col: 'weapon_level', name: 'Arma', icon: '🗡️', statBonus: { atk: 3 }, statDesc: '+3 ATK' },
        weapon: { key: 'weapon', col: 'weapon_level', name: 'Arma', icon: '🗡️', statBonus: { atk: 3 }, statDesc: '+3 ATK' },
        armadura: { key: 'armor', col: 'armor_level', name: 'Armadura', icon: '🛡️', statBonus: { def: 3, maxHp: 35 }, statDesc: '+3 DEF, +35 HP' },
        armor: { key: 'armor', col: 'armor_level', name: 'Armadura', icon: '🛡️', statBonus: { def: 3, maxHp: 35 }, statDesc: '+3 DEF, +35 HP' },
        escudo: { key: 'shield', col: 'shield_level', name: 'Escudo', icon: '🛡️', statBonus: { def: 3, maxHp: 25 }, statDesc: '+3 DEF, +25 HP' },
        shield: { key: 'shield', col: 'shield_level', name: 'Escudo', icon: '🛡️', statBonus: { def: 3, maxHp: 25 }, statDesc: '+3 DEF, +25 HP' },
        capacete: { key: 'helmet', col: 'helmet_level', name: 'Capacete / Elmo', icon: '🪖', statBonus: { def: 2, maxHp: 20, maxMp: 10 }, statDesc: '+2 DEF, +20 HP, +10 MP' },
        elmo: { key: 'helmet', col: 'helmet_level', name: 'Capacete / Elmo', icon: '🪖', statBonus: { def: 2, maxHp: 20, maxMp: 10 }, statDesc: '+2 DEF, +20 HP, +10 MP' },
        helmet: { key: 'helmet', col: 'helmet_level', name: 'Capacete / Elmo', icon: '🪖', statBonus: { def: 2, maxHp: 20, maxMp: 10 }, statDesc: '+2 DEF, +20 HP, +10 MP' },
        botas: { key: 'boots', col: 'boots_level', name: 'Botas', icon: '👢', statBonus: { agi: 2, def: 1 }, statDesc: '+2 AGI, +1 DEF' },
        boots: { key: 'boots', col: 'boots_level', name: 'Botas', icon: '👢', statBonus: { agi: 2, def: 1 }, statDesc: '+2 AGI, +1 DEF' },
        anel: { key: 'ring', col: 'ring_level', name: 'Anel', icon: '💍', statBonus: { atk: 2, crit: 0.3 }, statDesc: '+2 ATK, +0.3% CRIT' },
        ring: { key: 'ring', col: 'ring_level', name: 'Anel', icon: '💍', statBonus: { atk: 2, crit: 0.3 }, statDesc: '+2 ATK, +0.3% CRIT' },
        amuleto: { key: 'amulet', col: 'amulet_level', name: 'Amuleto', icon: '📿', statBonus: { maxHp: 30, maxMp: 15, crit: 0.2 }, statDesc: '+30 HP, +15 MP, +0.2% CRIT' },
        amulet: { key: 'amulet', col: 'amulet_level', name: 'Amuleto', icon: '📿', statBonus: { maxHp: 30, maxMp: 15, crit: 0.2 }, statDesc: '+30 HP, +15 MP, +0.2% CRIT' }
      };

      let selectedSlotKey = null;
      if (cmd === 'uparma' || cmd === 'melhorararma') selectedSlotKey = 'arma';
      else if (cmd === 'uparmadura') selectedSlotKey = 'armadura';
      else if (cmd === 'upescudo') selectedSlotKey = 'escudo';
      else if (cmd === 'upcapacete' || cmd === 'upelmo') selectedSlotKey = 'capacete';
      else if (cmd === 'upbotas') selectedSlotKey = 'botas';
      else if (cmd === 'upanel') selectedSlotKey = 'anel';
      else if (cmd === 'upamuleto') selectedSlotKey = 'amuleto';
      else if (args[0] && slotMap[args[0].toLowerCase()]) {
        selectedSlotKey = args[0].toLowerCase();
      }

      if (!selectedSlotKey) {
        const wL = char.weapon_level || 1;
        const aL = char.armor_level || 1;
        const sL = char.shield_level || 1;
        const hL = char.helmet_level || 1;
        const bL = char.boots_level || 1;
        const rL = char.ring_level || 1;
        const amL = char.amulet_level || 1;

        return replyFn(msg,
          `⚒️ *FORJA ANCESTRAL MULTI-SLOT — EXIT 8* ⚒️\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `Aprimora os teus equipamentos do Nível 1 ao 100!\n\n` +
          `🗡️ *Arma:* Nv. *${wL}/100* (+${(wL-1)*3} ATK)\n` +
          `🛡️ *Armadura:* Nv. *${aL}/100* (+${(aL-1)*3} DEF, +${(aL-1)*35} HP)\n` +
          `🛡️ *Escudo:* Nv. *${sL}/100* (+${(sL-1)*3} DEF, +${(sL-1)*25} HP)\n` +
          `🪖 *Capacete/Elmo:* Nv. *${hL}/100* (+${(hL-1)*2} DEF, +${(hL-1)*20} HP, +${(hL-1)*10} MP)\n` +
          `👢 *Botas:* Nv. *${bL}/100* (+${(bL-1)*2} AGI, +${(bL-1)*1} DEF)\n` +
          `💍 *Anel:* Nv. *${rL}/100* (+${(rL-1)*2} ATK, +${((rL-1)*0.3).toFixed(1)}% CRIT)\n` +
          `📿 *Amuleto:* Nv. *${amL}/100* (+${(amL-1)*30} HP, +${(amL-1)*15} MP)\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `👛 *O Teu Saldo:* ${char.coins.toLocaleString('en-US')} 🪙\n\n` +
          `💡 *Como aprimorar:*\n` +
          `▫️ *${prefix}up <slot> [quantidade]*\n` +
          `Exemplos:\n` +
          `👉 *${prefix}up arma* ou *${prefix}up arma 5*\n` +
          `👉 *${prefix}up armadura 3*\n` +
          `👉 *${prefix}up escudo* | *${prefix}up anel* | *${prefix}up botas*`
        );
      }

      const slot = slotMap[selectedSlotKey];
      const currentSlotLvl = Math.max(1, Math.min(100, Number(char[slot.col] || 1)));
      if (currentSlotLvl >= 100) {
        return replyFn(msg, `🌟 *${slot.name.toUpperCase()} EM NÍVEL MÁXIMO!* Já atingiu o nível supremo 100/100!`);
      }

      const qtyArg = args.find(a => /^\d+$/.test(a));
      const levelsToUpgrade = qtyArg ? Math.max(1, Math.min(100 - currentSlotLvl, parseInt(qtyArg, 10))) : 1;

      let totalCost = 0;
      for (let l = currentSlotLvl; l < currentSlotLvl + levelsToUpgrade; l++) {
        const baseCost = Math.floor(75 * Math.pow(l, 1.3));
        const maintCost = Math.floor(30 * Math.pow(l, 1.2));
        totalCost += (baseCost + maintCost);
      }

      const targetSlotLvl = currentSlotLvl + levelsToUpgrade;

      const isConfirmed = args.some(a => ['sim', 'confirmar', 'ok', 'up'].includes(a.toLowerCase()));
      if (!isConfirmed && levelsToUpgrade === 1) {
        return replyFn(msg,
          `⚒️ *FORJA ANCESTRAL: APRIMORAR ${slot.name.toUpperCase()}* ⚒️\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `${slot.icon} *Equipamento:* ${slot.name}\n` +
          `⭐ *Nível:* *${currentSlotLvl} / 100* ➔ *Nv. ${targetSlotLvl}*\n` +
          `📈 *Benefício:* ${slot.statDesc} por nível\n` +
          `💰 *Custo Total:* *${totalCost.toLocaleString('en-US')} moedas*\n` +
          `👛 *Saldo Atual:* ${char.coins.toLocaleString('en-US')} 🪙\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `Para confirmar, escreve:\n` +
          `👉 *${prefix}up ${selectedSlotKey} sim*\n` +
          `💡 Dica: podes forjar vários de uma vez com *${prefix}up ${selectedSlotKey} <qtd> sim*`
        );
      }

      if (char.coins < totalCost) {
        return replyFn(msg, `❌ Moedas insuficientes. Precisas de *${totalCost.toLocaleString('en-US')} 🪙* para aprimorar +${levelsToUpgrade} nível(is), mas tens apenas *${char.coins.toLocaleString('en-US')} 🪙*.`);
      }

      const accumulatedBonus = {};
      for (const [k, v] of Object.entries(slot.statBonus)) {
        accumulatedBonus[k] = v * levelsToUpgrade;
      }

      const res = db.upgradeIsekaiEquipment(groupId, senderId, slot.key, totalCost, targetSlotLvl, accumulatedBonus);
      if (!res.success) {
        return replyFn(msg, `❌ Não foi possível aprimorar: ${res.reason}`);
      }

      db.addIsekaiXp(groupId, senderId, levelsToUpgrade * 2);

      return replyFn(msg,
        `✨ *${slot.name.toUpperCase()} APRIMORADO COM SUCESSO!* ✨\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `${slot.icon} *${slot.name}:* Nv. *${currentSlotLvl}* ➔ *${targetSlotLvl} / 100* ⭐ (+${levelsToUpgrade} Níveis)\n` +
        `📈 *Bónus Concedido:* ${slot.statDesc} (+${levelsToUpgrade}x)\n` +
        `💰 Moedas gastas: *${totalCost.toLocaleString('en-US')} 🪙*\n` +
        `👛 Saldo restante: *${res.remainingCoins.toLocaleString('en-US')} 🪙*\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        (targetSlotLvl < 100 ? `💡 Próximo nível: *${prefix}up ${selectedSlotKey}*` : `🏆 Atingiste o nível MÁXIMO 100/100!`)
      );
    }

    case 'dungeons':
    case 'dg': {
      let text = `🌋 *AS 8 GRANDES DUNGEONS & MASMORRA INFINITA* 🌋\n`;
      text += `━━━━━━━━━━━━━━━━━━━━\n`;
      text += `Podes explorar a solo com *${prefix}dungeon solo <1..8>* ou em guilda com *${prefix}raid <1..8>*!\n\n`;

      text += `⚔️ *DUNGEONS LENDÁRIAS (1 a 4) — 100 ANDARES:*\n`;
      for (let i = 1; i <= 4; i++) {
        const dKey = Object.keys(isekai.DUNGEONS).find(k => isekai.DUNGEONS[k].num === i);
        const d = isekai.DUNGEONS[dKey];
        const prog = db.getDungeonProgress(groupId, dKey);
        const legItem = isekai.ITEMS[d.legendaryDrop];
        text += `${d.num}️⃣ *${d.name.toUpperCase()}*\n`;
        text += `   ▫️ Andares: *100* (Guilda: Andar ${prog.floor}/100) ${prog.completed ? '🏆 [CONQUISTADA]' : ''}\n`;
        text += `   ▫️ Drop Andar 100: *${legItem ? legItem.name : 'Espada Lendária'}*\n\n`;
      }

      text += `🔱 *GRANDES DUNGEONS MÍTICAS (5 a 8) — 200 ANDARES:*\n`;
      for (let i = 5; i <= 8; i++) {
        const dKey = Object.keys(isekai.DUNGEONS).find(k => isekai.DUNGEONS[k].num === i);
        const d = isekai.DUNGEONS[dKey];
        const prog = db.getDungeonProgress(groupId, dKey);
        const legItem = isekai.ITEMS[d.legendaryDrop];
        text += `${d.num}️⃣ *${d.name.toUpperCase()}*\n`;
        text += `   ▫️ Andares: *200* (Guilda: Andar ${prog.floor}/200) ${prog.completed ? '🏆 [CONQUISTADA]' : ''}\n`;
        text += `   ▫️ Drop Andar 200: *${legItem ? legItem.name : 'Arma Mítica'}*\n\n`;
      }

      text += `🌀 *MASMORRA INFINITA:* \`${prefix}dungeon inf\`\n`;
      text += `   ▫️ Andares infinitos sem limite! Andares 1 a 99 servem de aquecimento.\n`;
      text += `   ▫️ A partir do *Andar 100*, a dificuldade torna-se extrema e as recompensas de XP e moedas disparam!\n`;
      text += `   ▫️ Vê o ranking dos maiores exploradores com *${prefix}topdg*!\n`;

      text += `━━━━━━━━━━━━━━━━━━━━\n`;
      text += `💡 *Comandos Rápidos:*\n`;
      text += `▫️ *${prefix}dungeon solo <1..8>* — Desafio individual às masmorras\n`;
      text += `▫️ *${prefix}dungeon inf* — Desafio individual à Masmorra Infinita\n`;
      text += `▫️ *${prefix}fugir <1..8|inf>* — Recuar de andares difíceis\n`;
      text += `▫️ *${prefix}raid <1..8>* — Convocatória para raid de guilda`;
      return replyFn(msg, text);
    }

    case 'dungeon':
    case 'dungeonsolo':
    case 'masmorra': {
      let sub = String(args[0] || '').toLowerCase().trim();
      let targetFloorsArg = null;
      let dungeonNum = null;

      // Se o comando foi !dungeonsolo <1..8> [andares]
      if (cmd === 'dungeonsolo') {
        dungeonNum = parseInt(args[0], 10);
        targetFloorsArg = args[1];
        sub = 'solo';
      }
      // Se o jogador escreveu !dungeon <1..8> [andares]
      else if (/^[1-8]$/.test(sub)) {
        dungeonNum = parseInt(sub, 10);
        targetFloorsArg = args[1];
        sub = 'solo';
      }
      // Se escreveu !dungeon solo <1..8> [andares]
      else if (sub === 'solo') {
        dungeonNum = parseInt(args[1], 10);
        targetFloorsArg = args[2];
      }
      // Se escreveu !dungeon inf [andares] ou !dungeon infinita [andares]
      else if (sub === 'inf' || sub === 'infinita') {
        targetFloorsArg = args[1];
      }

      const char = db.getIsekaiCharacter(groupId, senderId);
      if (!char) return replyFn(msg, `⚠️ Cria primeiro a tua personagem com *${prefix}irpg*.`);

      // Função auxiliar para interpretar a quantidade de andares a subir
      function parseFloorsTarget(raw) {
        if (!raw) return 1;
        const s = String(raw).toLowerCase().trim();
        if (['auto', 'max', 'tudo', 'ate_derrotado', 'derrota', 'rush', 'infinito'].includes(s)) {
          return 100; // Limite seguro para subir consecutivamente até ser derrotado ou completar
        }
        const n = parseInt(s, 10);
        if (Number.isInteger(n) && n > 0) {
          return Math.min(100, n);
        }
        return 1;
      }

      // ═══ MASMORRA INFINITA (SUBIR 1 OU MÚLTIPLOS ANDARES ATÉ SER DERROTADO) ═══
      if (sub === 'inf' || sub === 'infinita') {
        if (char.hp <= 10) {
          return replyFn(msg, `⚠️ A tua vida está baixa (${char.hp}/${char.max_hp} HP). Descansa na pousada com *${prefix}cura* ou bebe uma poção antes de entrar na Masmorra Infinita!`);
        }
        if (char.mp < 8) {
          return replyFn(msg, `⚠️ A tua mana está esgotada (${char.mp}/${char.max_mp} MP). Descansa na pousada com *${prefix}cura* antes de desafiar a masmorra!`);
        }

        const targetFloors = parseFloorsTarget(targetFloorsArg);
        const prog = db.getInfiniteDungeonProgress(groupId, senderId);
        const initialFloor = prog.current_floor;
        const initialLevel = char.level;
        let currentFloor = initialFloor;
        let floorsCleared = 0;
        let totalXpWon = 0;
        let totalCoinsWon = 0;
        let bossCount = 0;
        let maintenanceOilsWon = 0;
        let lastCombat = null;
        let stopReason = 'target_reached';
        let defeatedBy = '';
        const growth = isekai.CLASSES[char.class]?.growth || { hp: 500, mp: 30, atk: 5, def: 4, agi: 3 };

        for (let i = 0; i < targetFloors; i++) {
          const floorInfo = isekai.getInfiniteFloorInfo(currentFloor);
          const pStats = isekai.calculateTotalStats(char);
          const combat = isekai.simulatePvECombat(pStats, floorInfo.enemy);
          lastCombat = combat;

          char.hp = combat.playerHpRemaining;
          char.mp = combat.playerMpRemaining;

          if (combat.victory) {
            floorsCleared++;
            totalXpWon += floorInfo.xp;
            totalCoinsWon += floorInfo.coins;

            if (floorInfo.isBoss) {
              bossCount++;
              maintenanceOilsWon += 1;
              db.addIsekaiItem(groupId, senderId, 'oleo_manutencao', 1);
            }

            const xpRes = db.addIsekaiXp(groupId, senderId, floorInfo.xp, growth);
            db.addIsekaiCoins(groupId, senderId, floorInfo.coins);

            const nextFloor = currentFloor + 1;
            const newHighest = Math.max(prog.highest_floor, nextFloor);
            db.setInfiniteDungeonProgress(groupId, senderId, nextFloor, newHighest);
            db.incrementDungeonStats(groupId, senderId, 1, floorInfo.isBoss ? 1 : 0);

            if (xpRes.leveledUp) {
              char.level = xpRes.newLevel;
              const updated = db.getIsekaiCharacter(groupId, senderId);
              if (updated) {
                char.max_hp = updated.max_hp;
                char.max_mp = updated.max_mp;
                char.atk = updated.atk;
                char.def = updated.def;
                char.agi = updated.agi;
              }
            }

            currentFloor = nextFloor;

            if (char.hp <= 10 || char.mp < 8) {
              stopReason = 'low_hp_mp';
              break;
            }
          } else {
            char.hp = 0;
            db.updateIsekaiCharacter(groupId, senderId, { hp: 0, mp: char.mp });
            defeatedBy = floorInfo.enemy.name;
            stopReason = 'defeated';
            break;
          }
        }

        if (stopReason !== 'defeated') {
          db.updateIsekaiCharacter(groupId, senderId, { hp: char.hp, mp: char.mp });
        }

        // Se pediu apenas 1 andar, mantém o formato de log detalhado
        if (targetFloors === 1 && lastCombat) {
          const floorInfo = isekai.getInfiniteFloorInfo(initialFloor);
          let text = `🌀 *MASMORRA INFINITA — ANDAR ${initialFloor}* 🌀\n━━━━━━━━━━━━━━━━━━━━\n`;
          text += `${char.name} VS *${floorInfo.enemy.name}*\n\n`;
          text += lastCombat.logs.join('\n') + '\n━━━━━━━━━━━━━━━━━━━━\n';

          if (lastCombat.victory) {
            const pStats = isekai.calculateTotalStats(char);
            let dropBonus = floorInfo.isBoss ? `\n🎁 Recompensa de Chefe: +1x Óleo de Manutenção!` : '';
            const lvlMsg = char.level > initialLevel ? `\n🎉 *SUBISTE PARA O NÍVEL ${char.level}!*` : '';
            text += `🏆 *VITÓRIA NO ANDAR ${initialFloor}!* 🏆\n`;
            text += `▫️ HP: *${char.hp}/${pStats.maxHp}* | MP: *${char.mp}/${pStats.maxMp}*\n`;
            text += `▫️ Recompensa: *+${floorInfo.xp} XP* | *+${floorInfo.coins} 🪙*${dropBonus}${lvlMsg}\n`;
            text += `▫️ Progresso: Desbloqueaste o *Andar ${currentFloor}*!\n`;
            if (currentFloor === 100) {
              text += `\n⚠️ *ATENÇÃO:* Atingiste o Andar 100! A partir daqui a distorção cósmica torna-se brutal e fugir é impossível!`;
            }
          } else {
            text += `💀 *DERROTA NO ANDAR ${initialFloor}!* 💀\n`;
            text += `Foste derrotado pela aberração cósmica e resgatado para a vila.\nUsa *${prefix}cura* para recuperar vida e mana antes de tentar novamente!`;
          }

          text += `\n━━━━━━━━━━━━━━━━━━━━\n💡 Próximo desafio: *${prefix}dungeon inf [andares|auto]*`;
          return replyFn(msg, text);
        }

        // Se subiu múltiplos andares (modo contínuo / auto / até ser derrotado)
        let text = `⚡ *EXPEDIÇÃO — MASMORRA INFINITA (EXIT 8)* ⚡\n`;
        text += `━━━━━━━━━━━━━━━━━━━━\n`;
        text += `🌀 *Andares percorridos:* Andar ${initialFloor} ➔ ${currentFloor} (*${floorsCleared}* andares superados!)\n\n`;
        text += `📊 *RECOMPENSAS ACUMULADAS:*\n`;
        text += `▫️ Experiência: *+${totalXpWon.toLocaleString('en-US')} XP*\n`;
        text += `▫️ Moedas de Ouro: *+${totalCoinsWon.toLocaleString('en-US')} 🪙*\n`;
        if (bossCount > 0) {
          text += `▫️ Lordes do Infinito batidos: *${bossCount}* (+${maintenanceOilsWon}x Óleo Mágico de Manutenção)\n`;
        }
        if (char.level > initialLevel) {
          text += `🎉 *SUBISTE DE NÍVEL:* Nível ${initialLevel} ➔ *Nível ${char.level}*!\n`;
        }
        text += `\n❤️ *ESTADO FINAL:* *${char.hp}/${char.max_hp} HP* | *${char.mp}/${char.max_mp} MP*\n`;
        text += `━━━━━━━━━━━━━━━━━━━━\n`;

        if (stopReason === 'defeated') {
          text += `💀 *DERROTA NO ANDAR ${currentFloor}!* 💀\n`;
          text += `Foste derrotado por *${defeatedBy}*. Foste socorrido para a vila com todo o saque guardado!\n`;
          text += `💡 Usa *${prefix}cura* na pousada antes de regressar!`;
        } else if (stopReason === 'low_hp_mp') {
          text += `⚠️ *RECUO ESTRATÉGICO:* O teu HP (${char.hp}) ou MP (${char.mp}) ficou crítico. Recuaste em segurança no Andar ${currentFloor}!\n`;
          text += `💡 Usa *${prefix}cura* e continua com *${prefix}dungeon inf [andares|auto]*!`;
        } else {
          text += `🏆 *EXPEDIÇÃO CONCLUÍDA!* Superaste com êxito os ${floorsCleared} andares pretendidos.\n`;
          text += `💡 Próximo avanço: *${prefix}dungeon inf [andares|auto]*`;
        }

        return replyFn(msg, text);
      }

      // ═══ MASMORRA SOLO (SUBIR 1 OU MÚLTIPLOS ANDARES ATÉ SER DERROTADO) ═══
      if (sub === 'solo') {
        if (!dungeonNum || dungeonNum < 1 || dungeonNum > 8) {
          return replyFn(msg,
            `🏰 *SISTEMA DE MASMORRAS EXIT 8*\n` +
            `━━━━━━━━━━━━━━━━━━━━\n` +
            `▫️ *${prefix}dungeon solo <1..8> [andares|auto]* ➔ Desafiar masmorra (ex: *${prefix}dungeon 1 10* ou *${prefix}dungeon 1 auto*)\n` +
            `▫️ *${prefix}dungeon inf [andares|auto]* ➔ Desafiar a Masmorra Infinita até ser derrotado\n` +
            `▫️ *${prefix}dungeons* ➔ Lista completa de masmorras disponíveis`
          );
        }

        const dungeonKeys = Object.keys(isekai.DUNGEONS);
        const dungeonKey = dungeonKeys.find(k => isekai.DUNGEONS[k].num === dungeonNum) || dungeonKeys[0];
        const dungeon = isekai.DUNGEONS[dungeonKey];

        const prog = db.getSoloDungeonProgress(groupId, senderId, dungeonKey);
        const initialFloor = Math.max(1, Math.min(dungeon.maxFloors, prog.floor));

        if (prog.completed === 1 && initialFloor >= dungeon.maxFloors) {
          return replyFn(msg,
            `🏆 *MASMORRA JÁ CONQUISTADA!*\n` +
            `Já derrotaste o chefe final e completaste todos os ${dungeon.maxFloors} andares de *${dungeon.name}*!\n` +
            `▫️ Desafia outras masmorras com *${prefix}dungeons*\n` +
            `▫️ Ou reinicia esta masmorra com *${prefix}fugir ${dungeonNum}* para a explorar de novo!`
          );
        }

        if (char.hp <= 10) {
          return replyFn(msg, `⚠️ A tua vida está baixa (${char.hp}/${char.max_hp} HP). Descansa na pousada com *${prefix}cura* ou bebe uma poção antes de entrar na Dungeon!`);
        }
        if (char.mp < 8) {
          return replyFn(msg, `⚠️ A tua mana está esgotada (${char.mp}/${char.max_mp} MP). Descansa na pousada com *${prefix}cura* antes de lutar!`);
        }

        const targetFloors = parseFloorsTarget(targetFloorsArg);
        const initialLevel = char.level;
        let currentFloor = initialFloor;
        let floorsCleared = 0;
        let totalXpWon = 0;
        let totalCoinsWon = 0;
        let bossCount = 0;
        let maintenanceOilsWon = 0;
        let legendaryDropObtained = null;
        let lastCombat = null;
        let stopReason = 'target_reached';
        let defeatedBy = '';
        const growth = isekai.CLASSES[char.class]?.growth || { hp: 500, mp: 30, atk: 5, def: 4, agi: 3 };

        for (let i = 0; i < targetFloors; i++) {
          const floorInfo = isekai.getDungeonFloorInfo(dungeonKey, currentFloor);
          const pStats = isekai.calculateTotalStats(char);
          const combat = isekai.simulatePvECombat(pStats, floorInfo.enemy);
          lastCombat = combat;

          char.hp = combat.playerHpRemaining;
          char.mp = combat.playerMpRemaining;

          if (combat.victory) {
            floorsCleared++;
            const isBoss = floorInfo.isBoss;
            const isFinal = floorInfo.isFinal;
            const xpWon = isBoss ? (isFinal ? 3500 : Math.floor(currentFloor * 14 + 100)) : Math.floor(currentFloor * 5 + 30);
            const coinsWon = isBoss ? (isFinal ? 8000 : Math.floor(currentFloor * 22 + 180)) : Math.floor(currentFloor * 7 + 45);

            totalXpWon += xpWon;
            totalCoinsWon += coinsWon;

            if (isBoss && !isFinal) {
              bossCount++;
              maintenanceOilsWon += 2;
              db.addIsekaiItem(groupId, senderId, 'oleo_manutencao', 2);
            }

            const xpRes = db.addIsekaiXp(groupId, senderId, xpWon, growth);
            db.addIsekaiCoins(groupId, senderId, coinsWon);
            db.incrementDungeonStats(groupId, senderId, 1, isBoss ? 1 : 0);

            if (xpRes.leveledUp) {
              char.level = xpRes.newLevel;
              const updated = db.getIsekaiCharacter(groupId, senderId);
              if (updated) {
                char.max_hp = updated.max_hp;
                char.max_mp = updated.max_mp;
                char.atk = updated.atk;
                char.def = updated.def;
                char.agi = updated.agi;
              }
            }

            if (isFinal) {
              const legItemKey = dungeon.legendaryDrop;
              const legItem = isekai.ITEMS[legItemKey];
              db.addIsekaiItem(groupId, senderId, legItemKey, 1);
              db.setSoloDungeonProgress(groupId, senderId, dungeonKey, dungeon.maxFloors, 1);
              legendaryDropObtained = legItem ? legItem.name : legItemKey;
              stopReason = 'dungeon_completed';
              break;
            } else {
              const nextFloor = Math.min(dungeon.maxFloors, currentFloor + 1);
              db.setSoloDungeonProgress(groupId, senderId, dungeonKey, nextFloor, 0);
              currentFloor = nextFloor;

              if (char.hp <= 10 || char.mp < 8) {
                stopReason = 'low_hp_mp';
                break;
              }
            }
          } else {
            char.hp = 0;
            db.updateIsekaiCharacter(groupId, senderId, { hp: 0, mp: char.mp });
            defeatedBy = floorInfo.enemy.name;
            stopReason = 'defeated';
            break;
          }
        }

        if (stopReason !== 'defeated') {
          db.updateIsekaiCharacter(groupId, senderId, { hp: char.hp, mp: char.mp });
        }

        // Se pediu apenas 1 andar, mantém o log detalhado clássico
        if (targetFloors === 1 && lastCombat) {
          const floorInfo = isekai.getDungeonFloorInfo(dungeonKey, initialFloor);
          let text = `🌋 *${dungeon.name.toUpperCase()} (SOLO) — ANDAR ${initialFloor}/${dungeon.maxFloors}* 🌋\n━━━━━━━━━━━━━━━━━━━━\n`;
          text += `${char.name} VS *${floorInfo.enemy.name}*\n\n`;
          text += lastCombat.logs.join('\n') + '\n━━━━━━━━━━━━━━━━━━━━\n';

          if (lastCombat.victory) {
            const pStats = isekai.calculateTotalStats(char);
            let dropMsg = '';
            if (floorInfo.isFinal) {
              const legItem = isekai.ITEMS[dungeon.legendaryDrop];
              dropMsg = `\n\n🌟 *DROP LENDÁRIO / MÍTICO CONQUISTADO A SOLO!*\nConquistaste a lendária *${legItem ? legItem.name : dungeon.legendaryDrop}*! (+${legItem?.atk || 100} ATK)\nO item foi guardado no teu inventário (*${prefix}inv*)!`;
            } else if (floorInfo.isBoss) {
              dropMsg = `\n🎁 Drop de Chefe: +2x Óleo Mágico de Manutenção!`;
            }

            const lvlMsg = char.level > initialLevel ? `\n🎉 *SUBISTE PARA O NÍVEL ${char.level}!*` : '';
            text += `🏆 *VITÓRIA NO ANDAR ${initialFloor}!* 🏆\n`;
            text += `▫️ HP: *${char.hp}/${pStats.maxHp}* | MP: *${char.mp}/${pStats.maxMp}*\n`;
            text += `▫️ Recompensa: *+${totalXpWon} XP* | *+${totalCoinsWon} 🪙*${dropMsg}${lvlMsg}\n`;
            if (!floorInfo.isFinal) {
              text += `▫️ Progresso Solo: Avançaste para o *Andar ${currentFloor}*!\n`;
            }
          } else {
            text += `💀 *DERROTA NO ANDAR ${initialFloor}!* 💀\n`;
            text += `O inimigo foi mais forte. Foste socorrido para a vila com 0 HP.\nRecupera na pousada (*${prefix}cura*) e aprimora a tua arma antes de tentar de novo!`;
          }

          text += `\n━━━━━━━━━━━━━━━━━━━━\n💡 Próximo andar: *${prefix}dungeon solo ${dungeonNum} [andares|auto]*`;
          return replyFn(msg, text);
        }

        // Se subiu múltiplos andares (modo contínuo / auto / até ser derrotado)
        let text = `⚡ *INCURSÃO RÁPIDA — ${dungeon.name.toUpperCase()}* ⚡\n`;
        text += `━━━━━━━━━━━━━━━━━━━━\n`;
        text += `🧗 *Progresso:* Andar ${initialFloor} ➔ ${currentFloor} (*${floorsCleared}* andares superados!)\n\n`;
        text += `📊 *RECOMPENSAS ACUMULADAS:*\n`;
        text += `▫️ Experiência: *+${totalXpWon.toLocaleString('en-US')} XP*\n`;
        text += `▫️ Moedas de Ouro: *+${totalCoinsWon.toLocaleString('en-US')} 🪙*\n`;
        if (bossCount > 0) {
          text += `▫️ Guardiões/Chefes derrotados: *${bossCount}* (+${maintenanceOilsWon}x Óleo Mágico de Manutenção)\n`;
        }
        if (legendaryDropObtained) {
          text += `\n🌟 *DROP LENDÁRIO:* Conquistaste *${legendaryDropObtained}* (+${isekai.ITEMS[dungeon.legendaryDrop]?.atk || 100} ATK)!\n`;
        }
        if (char.level > initialLevel) {
          text += `🎉 *SUBISTE DE NÍVEL:* Nível ${initialLevel} ➔ *Nível ${char.level}*!\n`;
        }
        text += `\n❤️ *ESTADO FINAL:* *${char.hp}/${char.max_hp} HP* | *${char.mp}/${char.max_mp} MP*\n`;
        text += `━━━━━━━━━━━━━━━━━━━━\n`;

        if (stopReason === 'defeated') {
          text += `💀 *DERROTA NO ANDAR ${currentFloor}!* 💀\n`;
          text += `Foste derrotado por *${defeatedBy}*. Foste socorrido para a vila com todas as tuas recompensas guardadas!\n`;
          text += `💡 Usa *${prefix}cura* para recuperar vida e mana antes de tentar novamente!`;
        } else if (stopReason === 'dungeon_completed') {
          text += `👑 *MASMORRA CONCLUÍDA COM SUCESSO!* Limpaste todos os ${dungeon.maxFloors} andares e derrotaste o chefe final!\n`;
        } else if (stopReason === 'low_hp_mp') {
          text += `⚠️ *RECUO ESTRATÉGICO:* O teu HP (${char.hp}) ou MP (${char.mp}) ficou crítico. Recuaste em segurança com o teu saque!\n`;
          text += `💡 Usa *${prefix}cura* e continua a partir do Andar ${currentFloor}!`;
        } else {
          text += `🏆 *INCURSÃO CONCLUÍDA!* Concluíste os ${floorsCleared} andares com sucesso.\n`;
          text += `💡 Próximo desafio: *${prefix}dungeon solo ${dungeonNum} [andares|auto]*`;
        }

        return replyFn(msg, text);
      }

      return replyFn(msg,
        `🏰 *MASMORRAS EXIT 8 — GUIA DE COMANDOS*\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `▫️ *${prefix}dungeon solo <1..8> [andares|auto]* — Subir andares (ex: *${prefix}dungeon 1 10* ou *${prefix}dungeon 1 auto*)\n` +
        `▫️ *${prefix}dungeon inf [andares|auto]* — Subir a Masmorra Infinita até ser derrotado\n` +
        `▫️ *${prefix}dungeons* — Lista de todas as masmorras\n` +
        `▫️ *${prefix}fugir <1..8|inf>* — Fugir e reiniciar progresso da masmorra`
      );
    }

    case 'fugir':
    case 'desistir':
    case 'render':
    case 'escapar': {
      if (activeDuels.has(groupId)) {
        const d = activeDuels.get(groupId);
        if (d && (d.p1.id === senderId || d.p2.id === senderId)) {
          return handleDuelAction(msg, groupId, senderId, 'fugir', replyFn);
        }
      }
      const char = db.getIsekaiCharacter(groupId, senderId);
      if (!char) return replyFn(msg, `⚠️ Cria primeiro a tua personagem com *${prefix}irpg*.`);

      const target = String(args[0] || '').toLowerCase().trim();
      if (!target) {
        return replyFn(msg, `Uso: *${prefix}fugir <1..8|inf>*\nExemplo: *${prefix}fugir 1* ou *${prefix}fugir inf*`);
      }

      if (target === 'inf' || target === 'infinita') {
        const prog = db.getInfiniteDungeonProgress(groupId, senderId);
        const check = isekai.canFleeFromDungeon('infinita', prog.current_floor);
        if (!check.canFlee) {
          return replyFn(msg, check.reason);
        }
        return replyFn(msg, `🏃 *FUGA BEM-SUCEDIDA!*\nRecuaste estrategicamente do *Andar ${prog.current_floor}* da Masmorra Infinita para a vila de Alvorada sem sofrer ferimentos letais.`);
      }

      const dungeonNum = parseInt(target, 10);
      if (!dungeonNum || dungeonNum < 1 || dungeonNum > 8) {
        return replyFn(msg, `Uso: *${prefix}fugir <1..8|inf>*`);
      }

      const dungeonKeys = Object.keys(isekai.DUNGEONS);
      const dungeonKey = dungeonKeys.find(k => isekai.DUNGEONS[k].num === dungeonNum) || dungeonKeys[0];
      const dungeon = isekai.DUNGEONS[dungeonKey];
      const prog = db.getSoloDungeonProgress(groupId, senderId, dungeonKey);

      const check = isekai.canFleeFromDungeon(dungeonKey, prog.floor);
      if (!check.canFlee) {
        return replyFn(msg, check.reason);
      }

      return replyFn(msg, `🏃 *FUGA BEM-SUCEDIDA!*\nRecuaste a tempo do *Andar ${prog.floor}* de *${dungeon.name}* para a vila de Alvorada!\nPodes recuperar na pousada (*${prefix}cura*) e tentar novamente quando estiveres mais preparado.`);
    }

    case 'topdg':
    case 'topdungeon': {
      const top = db.getTopInfiniteDungeon(groupId, 10);
      if (!top.length) {
        return replyFn(msg, `🌀 *RANKING DA MASMORRA INFINITA*\nAinda nenhum herói deste grupo explorou a Masmorra Infinita! Sê o primeiro com *${prefix}dungeon inf*!`);
      }

      let text = `🌀 *TOP 10 — GUERREIROS DA MASMORRA INFINITA* 🌀\n━━━━━━━━━━━━━━━━━━━━\n`;
      top.forEach((row, idx) => {
        const medal = idx === 0 ? '🥇' : (idx === 1 ? '🥈' : (idx === 2 ? '🥉' : `${idx + 1}.`));
        text += `${medal} *${row.name}* (Nv. ${row.level} ${row.class})\n   ▫️ Maior Andar Atingido: *Andar ${row.highest_floor}* 🏆\n`;
      });
      text += `━━━━━━━━━━━━━━━━━━━━\n💡 Desafia a masmorra com *${prefix}dungeon inf*!`;
      return replyFn(msg, text);
    }

    case 'raid': {
      const char = db.getIsekaiCharacter(groupId, senderId);
      if (!char) return replyFn(msg, `⚠️ Cria primeiro a tua personagem com *${prefix}irpg*.`);

      const dungeonNum = parseInt(args[0], 10);
      const dungeonKeys = Object.keys(isekai.DUNGEONS);
      const dungeonKey = dungeonKeys.find(k => isekai.DUNGEONS[k].num === dungeonNum) || dungeonKeys[0];
      const dungeon = isekai.DUNGEONS[dungeonKey];

      if (!dungeonNum || dungeonNum < 1 || dungeonNum > 8) {
        return replyFn(msg, `Uso: *${prefix}raid <1..8>*\nExemplo: *${prefix}raid 1* (Torre do Eclipse)\nEscreve *${prefix}dungeons* para ver a lista de dungeons.`);
      }

      const prog = db.getDungeonProgress(groupId, dungeonKey);
      const floor = Math.max(1, Math.min(dungeon.maxFloors, prog.floor));
      const floorInfo = isekai.getDungeonFloorInfo(dungeonKey, floor);

      const existingRaid = isekai.activeRaids.get(groupId);
      if (existingRaid && Date.now() < existingRaid.expiresAt) {
        return replyFn(msg, `⚠️ Já existe uma Raid convocada para *${existingRaid.dungeon.name}* (Andar ${existingRaid.floor})!\n` +
          `Membros na equipa: ${existingRaid.members.size}\n` +
          `Escreve *${prefix}entrarraid* para entrar ou *${prefix}iniciarraid* para combater.`);
      }

      const leaderStats = isekai.calculateTotalStats(char);
      const winChance = isekai.calculateRaidWinChance([leaderStats], floorInfo.enemy);

      const raidSession = {
        dungeonKey,
        dungeon,
        floor,
        floorInfo,
        leaderId: senderId,
        leaderName: char.name,
        members: new Set([senderId]),
        memberStats: new Map([[senderId, leaderStats]]),
        expiresAt: Date.now() + 120000
      };

      isekai.activeRaids.set(groupId, raidSession);

      const bossTag = floorInfo.isBoss ? (floorInfo.isFinal ? '🔥 *ULTRA BOSS FINAL*' : '💀 *CHEFE DE ANDAR*') : '👾 *MONSTROS DO ANDAR*';

      return replyFn(msg,
        `⚔️ *CONVOCAÇÃO DE RAID DE GUILDA!* ⚔️\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `👑 *Líder da Raid:* ${char.name}\n` +
        `🏰 *Dungeon:* *${dungeon.name}* (${dungeon.theme})\n` +
        `📍 *Andar:* *${floor} / ${dungeon.maxFloors}*\n` +
        `🛡️ *Inimigo:* ${bossTag} *${floorInfo.enemy.name}*\n` +
        `❤️ Vida do Inimigo: *${floorInfo.enemy.hp.toLocaleString('en-US')} HP* | ⚔️ ATK: ${floorInfo.enemy.atk}\n` +
        `✨ Habilidade Especial: *${floorInfo.enemy.skill}*\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `🎲 *Chances de Vitória Atuais:* *${winChance}%*\n` +
        `👥 *Membros na Raid (1):* ${char.name}\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `📢 *Aventureiros da Guilda:*\n` +
        `Escrevam *${prefix}entrarraid* para se juntarem e aumentarem as chances de vitória!\n` +
        `O líder pode começar o ataque com *${prefix}iniciarraid*.`
      );
    }

    case 'entrarraid':
    case 'entrar':
    case 'join': {
      const raid = isekai.activeRaids.get(groupId);
      if (!raid || Date.now() > raid.expiresAt) {
        return replyFn(msg, `ℹ️ Não há nenhuma Raid de Guilda ativa no momento. O líder pode convocar uma com *${prefix}raid <1..8>*.`);
      }

      if (raid.members.has(senderId)) {
        return replyFn(msg, `⚠️ Já estás na equipa desta Raid! Aguarda o líder iniciar com *${prefix}iniciarraid*.`);
      }

      const char = db.getIsekaiCharacter(groupId, senderId);
      if (!char) return replyFn(msg, `⚠️ Precisas de criar a tua personagem com *${prefix}irpg* antes de entrar em Raids.`);

      const stats = isekai.calculateTotalStats(char);
      raid.members.add(senderId);
      raid.memberStats.set(senderId, stats);

      const allStats = Array.from(raid.memberStats.values());
      const newWinChance = isekai.calculateRaidWinChance(allStats, raid.floorInfo.enemy);

      return replyFn(msg,
        `🛡️ *${char.name} entrou na Raid de Guilda!* (+${stats.atk} ATK | +${stats.maxHp} HP)\n` +
        `👥 Total de Guerreiros: *${raid.members.size}*\n` +
        `📈 *Novas Chances de Vitória:* *${newWinChance}%*\n` +
        `Escreve *${prefix}iniciarraid* quando a equipa estiver pronta!`
      );
    }

    case 'iniciarraid':
    case 'ir': {
      const raid = isekai.activeRaids.get(groupId);
      if (!raid || Date.now() > raid.expiresAt) {
        return replyFn(msg, `ℹ️ Nenhuma Raid ativa para iniciar. Inicia uma com *${prefix}raid <1..8>*.`);
      }

      if (senderId !== raid.leaderId && !(await isAdmin(msg))) {
        return replyFn(msg, `⛔ Apenas o líder da raid (*${raid.leaderName}*) ou um administrador do grupo pode iniciar o combate.`);
      }

      isekai.activeRaids.delete(groupId);

      const enemy = raid.floorInfo.enemy;
      const allStats = Array.from(raid.memberStats.values());
      const winChance = isekai.calculateRaidWinChance(allStats, enemy);
      const dice = Math.random() * 100;
      const victory = dice < winChance;

      let text = `⚔️ *COMBATE DE RAID INICIADO!* ⚔️\n`;
      text += `━━━━━━━━━━━━━━━━━━━━\n`;
      text += `🏰 *${raid.dungeon.name}* — Andar *${raid.floor} / ${raid.dungeon.maxFloors}*\n`;
      text += `👹 *Inimigo:* ${enemy.name} (${enemy.hp.toLocaleString('en-US')} HP | ${enemy.atk} ATK)\n`;
      text += `👥 *Guilda:* ${raid.members.size} aventureiros em combate\n`;
      text += `🎲 *Chances Calculadas:* ${winChance}%\n`;
      text += `━━━━━━━━━━━━━━━━━━━━\n`;

      if (victory) {
        text += `🎉 *VITÓRIA ÉPICA DA GUILDA!* 🎉\n`;
        text += `O temível *${enemy.name}* foi derrotado pelos heróis após um confronto titânico!\n\n`;

        const xpEarned = raid.floorInfo.isBoss ? (raid.floorInfo.isFinal ? 200 : 75) : 30;
        const coinsEarned = raid.floorInfo.isBoss ? (raid.floorInfo.isFinal ? 1000 : 400) : 140;

        for (const mId of raid.members) {
          db.addIsekaiCoins(groupId, mId, coinsEarned);
          db.addIsekaiXp(groupId, mId, xpEarned);
          db.incrementDungeonStats(groupId, mId, 1, raid.floorInfo.isBoss ? 1 : 0);
        }

        text += `💰 *Recompensas da Guilda:*\n`;
        text += `▫️ Cada participante recebeu: *+${coinsEarned} 🪙* e *+${xpEarned} XP*\n\n`;

        let dropMsg = '';
        if (raid.floorInfo.isFinal) {
          const legItemKey = raid.dungeon.legendaryDrop;
          const legItem = isekai.ITEMS[legItemKey];
          const luckyMemberId = Array.from(raid.members)[Math.floor(Math.random() * raid.members.size)];
          db.addIsekaiItem(groupId, luckyMemberId, legItemKey, 1);
          dropMsg = `🌟 *DROP LENDÁRIO / MÍTICO ÚNICO!*\nO aventureiro @${luckyMemberId} conquistou a lendária *${legItem ? legItem.name : legItemKey}* (+${legItem?.atk || 100} ATK)!`;
          db.setDungeonProgress(groupId, raid.dungeonKey, raid.dungeon.maxFloors, 1);
        } else {
          const nextFloor = Math.min(raid.dungeon.maxFloors, raid.floor + 1);
          db.setDungeonProgress(groupId, raid.dungeonKey, nextFloor, 0);
          text += `🗺️ *Progresso Salvo:* A guilda desbloqueou o *Andar ${nextFloor}*!\n`;

          if (raid.floorInfo.isBoss) {
            const luckyMemberId = Array.from(raid.members)[Math.floor(Math.random() * raid.members.size)];
            db.addIsekaiItem(groupId, luckyMemberId, 'oleo_manutencao', 2);
            dropMsg = `🎁 Recompensa bónus: 2x Óleo de Manutenção para @${luckyMemberId}!`;
          }
        }

        if (dropMsg) text += `\n${dropMsg}\n`;
      } else {
        text += `💀 *DERROTA DA GUILDA...*\n`;
        text += `O inimigo invocou a sua habilidade *[${enemy.skill}]* e derrotou os aventureiros!\n`;
        text += `Recuperem as vossas forças na pousada (*${prefix}cura*) e aprimorem as vossas armas (*${prefix}uparma*) antes de tentar novamente!`;
      }

      text += `\n━━━━━━━━━━━━━━━━━━━━\n💡 Próxima expedição: *${prefix}raid ${raid.dungeon.num}*`;
      return replyFn(msg, text);
    }

    case 'registrarguilda':
    case 'registraventureiro': {
      const char = db.getIsekaiCharacter(groupId, senderId);
      if (!char) return replyFn(msg, `⚠️ Cria primeiro a tua personagem com *${prefix}irpg*.`);

      if (char.guild_registered) {
        return replyFn(msg, `📜 Já estás registado na Guilda de Aventureiros!\n▫️ Patente Atual: *${char.adventurer_rank || 'Aprendiz'}*\n▫️ Missões Cumpridas: *${char.missions_completed}*\nUsa *${prefix}subirrank* para promoveres a tua patente.`);
      }

      db.registerAdventurerGuild(groupId, senderId);
      db.promoteAdventurerRank(groupId, senderId, 'Aprendiz');
      return replyFn(msg, `🔰 *REGISTO NA GUILDA DE AVENTUREIROS* 🔰\n━━━━━━━━━━━━━━━━━━━━\n🎉 Parabéns, *${char.name}*! Foste formalmente registado nos livros oficiais da guilda.\n▫️ Patente Inicial: *Aprendiz*\n▫️ Licença: Válida em todas as tavernas e missões do reino.\n━━━━━━━━━━━━━━━━━━━━\n💡 Cumpre missões em *${prefix}gui* e sobe até à patente *Lendário* com *${prefix}subirrank*!`);
    }

    case 'subirrank':
    case 'rankup': {
      const char = db.getIsekaiCharacter(groupId, senderId);
      if (!char) return replyFn(msg, `⚠️ Cria primeiro a tua personagem com *${prefix}irpg*.`);

      if (!char.guild_registered) {
        return replyFn(msg, `⚠️ Precisas de te registar na Guilda de Aventureiros primeiro! Usa *${prefix}registrarguilda*.`);
      }

      const curRankName = char.adventurer_rank || 'Aprendiz';
      const rankInfo = isekai.getAdventurerRankInfo(curRankName);

      if (rankInfo.isMax) {
        // Já é Lendário: verificar progressão de Herói / Vilão
        if (!char.destiny_path) {
          return replyFn(msg,
            `👑 *ALCANÇASTE O TOPO LENDÁRIO DA GUILDA!*\n` +
            `━━━━━━━━━━━━━━━━━━━━\n` +
            `A guilda já não tem mais patentes mortais para te oferecer.\n` +
            `Agora deves escolher o teu destino supremo entre a Luz e a Ruína:\n\n` +
            `🛡️ *${prefix}caminho heroi* — Torna-te um Guardião Heróico (+25% Max HP, +15% DEF)\n` +
            `⚔️ *${prefix}caminho vilao* — Torna-te um Lorde Vilão (+25% ATK, +15% Crítico)\n\n` +
            `Após a escolha, a progressão das patentes divinas dependerá unicamente de limpares andares de Dungeons e derrotares Bosses!`
          );
        }

        const hvInfo = isekai.getHeroVillainRankInfo(char.destiny_path, char.hero_villain_rank);
        if (hvInfo.isMax) {
          return replyFn(msg, `🌟 *PATENTE DIVINA MÁXIMA!*\nAtingiste o ápice supremo como *${hvInfo.current.name}*! És temido e reverenciado em todos os mundos.`);
        }

        const nextHV = hvInfo.next;
        const floorsCleared = Number(char.dungeon_floors_cleared || 0);
        const bossesKilled = Number(char.dungeon_boss_kills || 0);
        const floorsOk = floorsCleared >= nextHV.minFloors;
        const bossesOk = bossesKilled >= nextHV.minBosses;

        if (!floorsOk || !bossesOk) {
          let falta = `Requisitos para promover para *${nextHV.name}* (Tier ${nextHV.tier}):\n`;
          falta += `▫️ Andares de Masmorras limpos: *${nextHV.minFloors}* (Concluídos: ${floorsCleared}) ${floorsOk ? '✅' : '❌'}\n`;
          falta += `▫️ Bosses de Dungeons derrotados: *${nextHV.minBosses}* (Derrotados: ${bossesKilled}) ${bossesOk ? '✅' : '❌'}\n\n`;
          falta += `💡 Desafia masmorras a solo (*${prefix}dungeon solo <1..8>*), em guilda (*${prefix}raid*) ou a Masmorra Infinita (*${prefix}dg inf*) para avançares!`;
          return replyFn(msg, `⏳ *REQUISITOS INCOMPLETOS*\n${falta}`);
        }

        db.promoteHeroVillainRank(groupId, senderId, nextHV.tier);
        if (nextHV.rewardCoins > 0) {
          db.addIsekaiCoins(groupId, senderId, nextHV.rewardCoins);
        }

        const pathLabel = char.destiny_path === 'heroi' ? '🛡️ HERÓI SUPREMO' : '⚔️ VILÃO SOBERANO';
        let promoText = `👑 *PROMOÇÃO DE PATENTE SUPREMA (${pathLabel})!* 👑\n━━━━━━━━━━━━━━━━━━━━\n`;
        promoText += `Conquistaste as profundezas das masmorras mais temíveis do cosmos!\n\n`;
        promoText += `▫️ Nova Patente Divina: *${nextHV.name}* (Tier ${nextHV.tier}) 🌟\n`;
        if (nextHV.rewardCoins > 0) {
          promoText += `▫️ Recompensa em Moedas: *+${nextHV.rewardCoins.toLocaleString('en-US')} 🪙*\n`;
        }
        promoText += `━━━━━━━━━━━━━━━━━━━━\n`;
        promoText += `Os teus atributos e poderes foram ampliados! Consulta *${prefix}heroi* e *${prefix}stats*!`;
        return replyFn(msg, promoText);
      }

      const next = rankInfo.next;
      const levelOk = char.level >= next.minLevel;
      const questsOk = char.missions_completed >= next.minQuests;

      if (!levelOk || !questsOk) {
        let falta = `Requisitos para promover para *${next.rank}* (${next.title}):\n`;
        falta += `▫️ Nível necessário: *${next.minLevel}* (O teu nível: ${char.level}) ${levelOk ? '✅' : '❌'}\n`;
        falta += `▫️ Missões concluídas: *${next.minQuests}* (As tuas missões: ${char.missions_completed}) ${questsOk ? '✅' : '❌'}\n\n`;
        falta += `💡 Cumpre mais missões com *${prefix}ace* ou sobe de nível combatendo em *${prefix}lutar*!`;
        return replyFn(msg, `⏳ *REQUISITOS INCOMPLETOS*\n${falta}`);
      }

      // Promover
      db.promoteAdventurerRank(groupId, senderId, next.rank);
      if (next.rewardCoins > 0) {
        db.addIsekaiCoins(groupId, senderId, next.rewardCoins);
      }

      let promoText = `🎖️ *PROMOÇÃO DE AVENTUREIRO NA GUILDA!* 🎖️\n━━━━━━━━━━━━━━━━━━━━\n`;
      promoText += `Parabéns, herói *${char.name}*!\n`;
      promoText += `A tua dedicação ao reino foi reconhecida pelo Conselho dos Anciãos.\n\n`;
      promoText += `▫️ Nova Patente: *${next.rank}* 🌟\n`;
      promoText += `▫️ Título Oficial: *${next.title}*\n`;
      if (next.rewardCoins > 0) {
        promoText += `▫️ Prémio de Promoção: *+${next.rewardCoins.toLocaleString('en-US')} 🪙*\n`;
      }
      promoText += `━━━━━━━━━━━━━━━━━━━━\n`;
      promoText += `Consulta o próximo objetivo em *${prefix}rankav*!`;
      return replyFn(msg, promoText);
    }

    case 'caminho':
    case 'escolhercaminho': {
      const char = db.getIsekaiCharacter(groupId, senderId);
      if (!char) return replyFn(msg, `⚠️ Cria primeiro a tua personagem com *${prefix}irpg*.`);

      if (char.adventurer_rank !== 'Lendário') {
        return replyFn(msg, `🔒 O Caminho de Herói ou Vilão só pode ser escolhido após alcançares a patente *Lendário* na guilda (tua patente: *${char.adventurer_rank || 'Aprendiz'}*)!\nUsa *${prefix}subirrank* para evoluir.`);
      }

      const choice = String(args[0] || '').toLowerCase().trim();

      if (char.destiny_path) {
        const pathName = char.destiny_path === 'heroi' ? '🛡️ Herói' : '⚔️ Vilão';
        return replyFn(msg, `⚡ O teu destino já foi traçado como *${pathName}* (Patente: *${char.hero_villain_rank || 'Iniciante'}*)!\nExplora Dungeons (*${prefix}dungeon solo* ou *${prefix}dg inf*) e usa *${prefix}subirrank* para evoluir.`);
      }

      if (choice !== 'heroi' && choice !== 'vilao') {
        return replyFn(msg,
          `⚖️ *A BIFURCAÇÃO DO DESTINO SUPREMO* ⚖️\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `Superaste os limites dos aventureiros normais! Escolhe o teu caminho:\n\n` +
          `🛡️ *1. HERÓI:* \`${prefix}caminho heroi\`\n` +
          `▫️ Bónus: *+25% Vida Máxima* & *+15% Defesa*\n` +
          `▫️ Vantagem: Sobrevivência inabalável em masmorras e proteção do grupo.\n\n` +
          `⚔️ *2. VILÃO:* \`${prefix}caminho vilao\`\n` +
          `▫️ Bónus: *+25% Poder de Ataque* & *+15% Chance Crítica*\n` +
          `▫️ Vantagem: Aniquilação rápida de monstros e bosses em investidas solo.\n\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `⚠️ Esta escolha é permanente e definitiva!`
        );
      }

      const initialRank = choice === 'heroi' ? 'Herói Iniciante' : 'Vilão Renegado';
      db.setDestinyPath(groupId, senderId, choice, 1);

      const pathName = choice === 'heroi' ? '🛡️ HERÓI PROTETOR' : '⚔️ VILÃO DESTRUIDOR';
      const perks = choice === 'heroi' ? '+25% Max HP e +15% DEF' : '+25% ATK e +15% Crítico';

      return replyFn(msg,
        `🌟 *O DESTINO FOI ESCOLHIDO!* 🌟\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `O aventureiro *${char.name}* consagrou a sua alma como *${pathName}*!\n` +
        `▫️ Patente Inicial: *${initialRank}* (Tier 1)\n` +
        `▫️ Bónus Ativos: *${perks}*\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `A partir de agora, para subires de patente deves desafiar as masmorras e derrotar Bosses de Dungeons!\n` +
        `Consulta o teu herói com *${prefix}heroi* e o teu progresso com *${prefix}subirrank*.`
      );
    }

    case 'rankaventureiro':
    case 'rankav':
    case 'ranks': {
      const char = db.getIsekaiCharacter(groupId, senderId);
      const curRankName = char ? (char.adventurer_rank || 'Aprendiz') : 'Aprendiz';
      const rankInfo = isekai.getAdventurerRankInfo(curRankName);

      let text = `🏅 *HIERARQUIA DA GUILDA DE AVENTUREIROS* 🏅\n━━━━━━━━━━━━━━━━━━━━\n`;
      if (char) {
        text += `👤 *Aventureiro:* ${char.name}\n`;
        text += `🎖️ *Patente Atual:* *${curRankName}* (${rankInfo.current.title})\n`;
        text += `⭐ *Nível:* ${char.level} | 📜 *Missões:* ${char.missions_completed}\n`;
        if (char.destiny_path) {
          const pathIcon = char.destiny_path === 'heroi' ? '🛡️ Herói' : '⚔️ Vilão';
          const hvInfo = isekai.getHeroVillainRankInfo(char.destiny_path, char.hero_villain_rank);
          const rankTitle = hvInfo.current ? hvInfo.current.name : 'Iniciante';
          text += `👑 *Caminho:* ${pathIcon} — *${rankTitle}*\n`;
          text += `🏰 *Dungeon Stats:* ${char.dungeon_floors_cleared || 0} andares | ${char.dungeon_boss_kills || 0} bosses\n`;
        }
        if (rankInfo.next) {
          text += `🎯 *Próxima Patente:* *${rankInfo.next.rank}* (Requer Nv. ${rankInfo.next.minLevel} & ${rankInfo.next.minQuests} Missões)\n`;
        } else if (!char.destiny_path) {
          text += `👑 *Parabéns:* Atingiste o topo lendário! Escolhe o teu caminho com *${prefix}caminho heroi* ou *${prefix}caminho vilao*!\n`;
        } else {
          const hvInfo = isekai.getHeroVillainRankInfo(char.destiny_path, char.hero_villain_rank);
          if (hvInfo.next) {
            text += `🎯 *Próxima Patente Suprema:* *${hvInfo.next.name}* (Requer ${hvInfo.next.minFloors} andares e ${hvInfo.next.minBosses} bosses de dungeon)\n`;
          }
        }
        text += `━━━━━━━━━━━━━━━━━━━━\n`;
      }

      text += `📜 *Escadaria de Patentes da Guilda:*\n`;
      isekai.ADVENTURER_RANKS.forEach((r) => {
        const isCurrent = r.rank.toLowerCase() === curRankName.toLowerCase();
        const pin = isCurrent ? '👉 ' : '▫️ ';
        text += `${pin}*${r.rank}* (${r.title}) — Nv. ${r.minLevel}+ | ${r.minQuests} Missões\n`;
      });

      text += `\n👑 *Patentes Divinas Além do Lendário (Herói / Vilão):*\n`;
      text += `▫️ Tier 1: Herói Iniciante / Vilão Renegado (15 andares, 2 bosses)\n`;
      text += `▫️ Tier 2: Herói Guardião / Vilão Tirano (40 andares, 6 bosses)\n`;
      text += `▫️ Tier 3: Herói Nobre / Lorde Caótico (80 andares, 12 bosses)\n`;
      text += `▫️ Tier 4: Herói Sagrado / Soberano da Ruína (140 andares, 20 bosses)\n`;
      text += `▫️ Tier 5: Semideus Heróico / Divindade Suprema (220 andares, 32 bosses)\n`;

      text += `\n━━━━━━━━━━━━━━━━━━━━\n`;
      text += `💡 Usa *${prefix}subirrank* para promover a tua patente!`;
      return replyFn(msg, text);
    }

    case 'party':
    case 'iparty': {
      const sub = (args[0] || '').toLowerCase().trim();
      const char = db.getIsekaiCharacter(groupId, senderId);
      if (!char) return replyFn(msg, `⚠️ Cria primeiro a tua personagem com *${prefix}irpg*.`);

      if (!sub || sub === 'ajuda' || sub === 'help') {
        let helpText = `👥 *SISTEMA DE PARTIES & MASMORRAS* 👥\n━━━━━━━━━━━━━━━━━━━━\n`;
        helpText += `Forma grupos de aventureiros com amigos para explorar masmorras e dungeons sem depender da guilda inteira!\n\n`;
        helpText += `▫️ *${prefix}party criar* — Criar uma party neste grupo\n`;
        helpText += `▫️ *${prefix}party convidar @user* — Convidar um aventureiro\n`;
        helpText += `▫️ *${prefix}party entrar* — Entrar na party aberta\n`;
        helpText += `▫️ *${prefix}party info* — Ver membros da equipa\n`;
        helpText += `▫️ *${prefix}party sair* — Sair da party\n`;
        helpText += `▫️ *${prefix}party dungeon <1..4>* — Iniciar investida à masmorra com a party!\n`;
        helpText += `━━━━━━━━━━━━━━━━━━━━`;
        return replyFn(msg, helpText);
      }

      if (sub === 'criar') {
        const existing = isekai.activeParties.get(groupId);
        if (existing && Date.now() < existing.expiresAt && existing.leaderId !== senderId) {
          return replyFn(msg, `⚠️ Já existe uma party ativa criada por *${existing.leaderName}*. Escreve *${prefix}party entrar* para juntar-te ou aguarda que termine.`);
        }

        const party = {
          leaderId: senderId,
          leaderName: char.name,
          members: new Set([senderId]),
          memberStats: new Map([[senderId, isekai.calculateTotalStats(char)]]),
          createdAt: Date.now(),
          expiresAt: Date.now() + 15 * 60 * 1000 // 15 minutos
        };

        isekai.activeParties.set(groupId, party);
        return replyFn(msg, `👥 *PARTY FORMADA COM SUCESSO!* 👥\n━━━━━━━━━━━━━━━━━━━━\nLíder da Equipa: *${char.name}*\n▫️ Membros (1/5): *${char.name}*\n\nOutros jogadores podem entrar escrevendo: *${prefix}party entrar*\nQuando prontos, o líder digita: *${prefix}party dungeon <1..4>*`);
      }

      if (sub === 'entrar' || sub === 'join') {
        const party = isekai.activeParties.get(groupId);
        if (!party || Date.now() > party.expiresAt) {
          return replyFn(msg, `⚠️ Não há nenhuma party aberta no momento. Cria uma com *${prefix}party criar*.`);
        }
        if (party.members.has(senderId)) {
          return replyFn(msg, `ℹ️ Já estás na party de *${party.leaderName}*!`);
        }
        if (party.members.size >= 5) {
          return replyFn(msg, `❌ A party já está cheia (máximo 5 aventureiros).`);
        }

        party.members.add(senderId);
        party.memberStats.set(senderId, isekai.calculateTotalStats(char));
        party.expiresAt = Date.now() + 15 * 60 * 1000;

        return replyFn(msg, `✅ *${char.name} entrou na party!* (Total: ${party.members.size}/5 membros).\nO líder *${party.leaderName}* pode avançar com *${prefix}party dungeon <1..4>*.`);
      }

      if (sub === 'sair' || sub === 'leave') {
        const party = isekai.activeParties.get(groupId);
        if (!party || !party.members.has(senderId)) {
          return replyFn(msg, `ℹ️ Não estás em nenhuma party ativa.`);
        }
        if (party.leaderId === senderId) {
          isekai.activeParties.delete(groupId);
          return replyFn(msg, `🚪 O líder *${char.name}* desfez a party.`);
        }
        party.members.delete(senderId);
        party.memberStats.delete(senderId);
        return replyFn(msg, `🚪 *${char.name}* saiu da party.`);
      }

      if (sub === 'info') {
        const party = isekai.activeParties.get(groupId);
        if (!party || Date.now() > party.expiresAt) {
          return replyFn(msg, `⚠️ Nenhuma party ativa neste grupo. Cria uma com *${prefix}party criar*.`);
        }
        let pText = `👥 *DETALHES DA PARTY ATIVA*\n━━━━━━━━━━━━━━━━━━━━\n`;
        pText += `Líder: *${party.leaderName}*\n`;
        pText += `Membros (${party.members.size}/5):\n`;
        for (const mId of party.members) {
          const mChar = db.getIsekaiCharacter(groupId, mId);
          pText += `▫️ *${mChar?.name || mId}* (Nv. ${mChar?.level || 1} - ${mChar?.class || 'Guerreiro'})\n`;
        }
        pText += `\n━━━━━━━━━━━━━━━━━━━━\nComandos: *${prefix}party entrar* | *${prefix}party dungeon <1..4>*`;
        return replyFn(msg, pText);
      }

      if (sub === 'dungeon' || sub === 'masmorra' || sub === 'dg') {
        const party = isekai.activeParties.get(groupId);
        if (!party || Date.now() > party.expiresAt) {
          return replyFn(msg, `⚠️ Nenhuma party ativa. Cria uma com *${prefix}party criar*.`);
        }
        if (party.leaderId !== senderId && !(await isAdmin(msg))) {
          return replyFn(msg, `⚠️ Apenas o líder da party (*${party.leaderName}*) pode iniciar a expedição.`);
        }

        const dungeonNum = parseInt(args[1], 10) || 1;
        const dungeonKeys = Object.keys(isekai.DUNGEONS);
        const dungeonKey = dungeonKeys.find(k => isekai.DUNGEONS[k].num === dungeonNum) || dungeonKeys[0];
        const dungeon = isekai.DUNGEONS[dungeonKey];

        const progress = db.getDungeonProgress(groupId, dungeonKey);
        const floor = progress.floor || 1;
        const floorInfo = isekai.getDungeonFloorInfo(dungeonKey, floor);
        const enemy = floorInfo.enemy;

        // Atualizar stats de todos os membros
        const allStats = [];
        for (const mId of party.members) {
          const mChar = db.getIsekaiCharacter(groupId, mId);
          if (mChar) allStats.push(isekai.calculateTotalStats(mChar));
        }

        const winChance = isekai.calculateRaidWinChance(allStats, enemy);
        const roll = Math.random() * 100;
        const victory = roll <= winChance;

        // Limpar party após combate
        isekai.activeParties.delete(groupId);

        let dText = `🛡️ *EXPEDIÇÃO DA PARTY À MASMORRA!* 🛡️\n━━━━━━━━━━━━━━━━━━━━\n`;
        dText += `🏰 *${dungeon.name}* — Andar *${floor} / ${dungeon.maxFloors}*\n`;
        dText += `👥 Membros em combate: *${party.members.size} aventureiros*\n`;
        dText += `👹 Inimigo: *${enemy.name}* (HP: ${enemy.hp} | ATK: ${enemy.atk})\n`;
        dText += `🎲 Probabilidade de Vitória Calculada: *${winChance}%*\n━━━━━━━━━━━━━━━━━━━━\n`;

        if (victory) {
          dText += `🎉 *VITÓRIA DA PARTY!* 🎉\n`;
          dText += `A equipa derrotou *${enemy.name}* com táticas coordenadas!\n\n`;

          const xpGain = floorInfo.isBoss ? (floorInfo.isFinal ? 200 : 75) : 30;
          const coinsGain = floorInfo.isBoss ? (floorInfo.isFinal ? 1000 : 400) : 140;

          for (const mId of party.members) {
            db.addIsekaiCoins(groupId, mId, coinsGain);
            db.addIsekaiXp(groupId, mId, xpGain);
            db.incrementDungeonStats(groupId, mId, 1, floorInfo.isBoss ? 1 : 0);
            // Consumo de mana e vida moderado
            const mChar = db.getIsekaiCharacter(groupId, mId);
            if (mChar) {
              const newHp = Math.max(15, mChar.hp - Math.floor(mChar.hp * 0.15));
              const newMp = Math.max(5, mChar.mp - 15);
              db.updateIsekaiCharacter(groupId, mId, { hp: newHp, mp: newMp });
            }
          }

          dText += `💰 *Recompensas:* Cada membro recebeu *+${coinsGain} 🪙* e *+${xpGain} XP*!\n`;

          if (floorInfo.isFinal) {
            const legItemKey = dungeon.legendaryDrop;
            const legItem = isekai.ITEMS[legItemKey];
            const lucky = Array.from(party.members)[Math.floor(Math.random() * party.members.size)];
            db.addIsekaiItem(groupId, lucky, legItemKey, 1);
            db.setDungeonProgress(groupId, dungeonKey, dungeon.maxFloors, 1);
            dText += `\n🌟 *DROP LENDÁRIO / MÍTICO CONQUISTADO!*\nO aventureiro @${lucky} obteve a lendária *${legItem ? legItem.name : legItemKey}*!\n`;
          } else {
            const nextFloor = Math.min(dungeon.maxFloors, floor + 1);
            db.setDungeonProgress(groupId, dungeonKey, nextFloor, 0);
            dText += `🗺️ Desbloqueado o *Andar ${nextFloor}* da Masmorra!\n`;
          }
        } else {
          dText += `💀 *A PARTY FOI DERROTADA!*\n`;
          dText += `O poder de *${enemy.name}* sobrepôs-se à vossa equipa.\n`;
          dText += `Descansen na pousada (*${prefix}cura*) e forjem as vossas armas antes de tentar de novo!`;
        }

        dText += `\n━━━━━━━━━━━━━━━━━━━━\n💡 Próxima expedição: *${prefix}party criar*`;
        return replyFn(msg, dText);
      }

      return replyFn(msg, `Uso: *${prefix}party <criar|entrar|sair|info|dungeon>*`);
    }

    // ═══ COMANDOS DE FOTO DO HERÓI ISEKAI RPG ═══
    case 'setfotoheroi':
    case 'isetfoto':
    case 'fotoheroi':
    case 'avatarheroi':
      return handleSetIsekaiAvatarCommand(msg, groupId, senderId, replyFn);

    case 'delfotoheroi':
    case 'idelavatar':
    case 'removerfotoheroi':
      return handleDeleteIsekaiAvatarCommand(msg, groupId, senderId, replyFn);

    // ═══ AÇÕES DE COMBATE DO DUELO INTERATIVO ═══
    case 'atacar':
    case 'golpe':
    case 'atk':
    case 'a':
      return handleDuelAction(msg, groupId, senderId, 'atacar', replyFn);

    case 'defender':
    case 'defesa':
    case 'def':
    case 'd':
      return handleDuelAction(msg, groupId, senderId, 'defender', replyFn);

    case 'magia':
    case 'habilidade':
    case 'skill':
    case 'm':
      return handleDuelAction(msg, groupId, senderId, 'magia', replyFn);

    case 'item':
    case 'pocao':
      if (activeDuels.has(groupId)) {
        return handleDuelAction(msg, groupId, senderId, 'item', replyFn);
      }
      return replyFn(msg, `ℹ️ Usa *${prefix}iinv* para ver o inventário ou *${prefix}iusar <item>* para usar fora de combate.`);
  }

  return false;
}


function getPendingDuelForUser(groupId, senderId) {
  const senderDigits = String(senderId || '').replace(/\D/g, '');
  let challenge = isekai.pendingDuels.get(`${groupId}:${senderId}`) ||
                  (senderDigits ? isekai.pendingDuels.get(`${groupId}:${senderDigits}`) : null);

  if (!challenge) {
    for (const [k, c] of isekai.pendingDuels.entries()) {
      if (k.startsWith(`${groupId}:`) && c && Date.now() <= c.expiresAt) {
        if (c.targetId === senderId || (senderDigits && c.targetDigits && c.targetDigits === senderDigits)) {
          challenge = c;
          break;
        }
      }
    }
  }

  // Fallback de resiliência: se só existe 1 desafio ativo no grupo e quem responde não é o desafiante
  if (!challenge) {
    const activeInGroup = [];
    for (const [k, c] of isekai.pendingDuels.entries()) {
      if (k.startsWith(`${groupId}:`) && c && Date.now() <= c.expiresAt) {
        if (!activeInGroup.includes(c)) activeInGroup.push(c);
      }
    }
    if (activeInGroup.length === 1) {
      const c = activeInGroup[0];
      const challengerDigits = String(c.challengerId || '').replace(/\D/g, '');
      if (c.challengerId !== senderId && (!senderDigits || senderDigits !== challengerDigits)) {
        challenge = c;
      }
    }
  }

  return challenge;
}

function clearPendingDuel(groupId, challenge) {
  if (!challenge) return;
  for (const [k, c] of isekai.pendingDuels.entries()) {
    if (k.startsWith(`${groupId}:`) && (c === challenge || c.challengerId === challenge.challengerId)) {
      isekai.pendingDuels.delete(k);
    }
  }
}

const activeDuels = new Map(); // groupId -> duelState

function clearActiveDuel(groupId) {
  const d = activeDuels.get(groupId);
  if (d && d.timeoutTimer) {
    clearTimeout(d.timeoutTimer);
  }
  activeDuels.delete(groupId);
}

function resetDuelTimeout(duel, replyFn) {
  if (duel.timeoutTimer) clearTimeout(duel.timeoutTimer);
  duel.timeoutTimer = setTimeout(async () => {
    const afk = duel.currentTurnId === duel.p1.id ? duel.p1 : duel.p2;
    const winner = duel.currentTurnId === duel.p1.id ? duel.p2 : duel.p1;
    clearActiveDuel(duel.groupId);

    const prizeMsg = awardDuelPrize(duel, winner, afk, duel.groupId);
    const timeoutText = `⏱️ *TEMPO ESGOTADO NO DUELO!*\n━━━━━━━━━━━━━━━━━━━━\nO duelista *${afk.name}* não respondeu no prazo de 60 segundos e perdeu por W.O.!\n\n🏆 *VENCEDOR:* *${winner.name}*! 👑\n${prizeMsg}`;
    try {
      await replyFn({ from: duel.groupId }, timeoutText);
    } catch {}
  }, 60000);
  duel.timeoutTimer.unref?.();
}

function awardDuelPrize(duel, winner, loser, groupId) {
  let prizeMsg = '';
  const p1Char = db.getIsekaiCharacter(groupId, winner.id);
  const p2Char = db.getIsekaiCharacter(groupId, loser.id);

  if (duel.betType === 'coins' && duel.betValue > 0) {
    const totalPrize = duel.betValue * 2;
    db.addIsekaiCoins(groupId, winner.id, totalPrize);
    prizeMsg = `💰 Prémio: *${totalPrize.toLocaleString('en-US')} 🪙* transferidas para o vencedor!`;
  } else if (duel.betType === 'xp' && duel.betValue > 0) {
    db.addIsekaiXp(groupId, winner.id, duel.betValue);
    db.deductIsekaiXp(groupId, loser.id, duel.betValue);
    prizeMsg = `⭐ XP: *+${duel.betValue} XP* transferidos de ${loser.name} para ${winner.name}!`;
  } else if (duel.betType === 'item' && duel.betItemKey) {
    if (winner.id === duel.challengerId) {
      prizeMsg = `🎁 Item: *${isekai.ITEMS[duel.betItemKey]?.name || duel.betItemKey}* preservado pelo campeão!`;
    } else {
      db.transferIsekaiItem(groupId, duel.challengerId, winner.id, duel.betItemKey, 1);
      prizeMsg = `🎁 Item transferido: *${isekai.ITEMS[duel.betItemKey]?.name || duel.betItemKey}* foi entregue a ${winner.name}!`;
    }
  } else {
    prizeMsg = `🤝 Duelo de Honra concluído com sucesso!`;
  }

  db.addIsekaiXp(groupId, winner.id, 45);
  db.addIsekaiXp(groupId, loser.id, 15);
  if (p1Char) db.updateIsekaiCharacter(groupId, winner.id, { battles_won: (p1Char.battles_won || 0) + 1 });
  if (p2Char) db.updateIsekaiCharacter(groupId, loser.id, { battles_lost: (p2Char.battles_lost || 0) + 1 });

  return prizeMsg;
}

function formatDuelTurnMessage(duel, lastActionLog = '') {
  const p1Bar = makeProgressBar(Math.max(0, duel.p1.hp), duel.p1.maxHp, 8, '🟩', '🟥');
  const p2Bar = makeProgressBar(Math.max(0, duel.p2.hp), duel.p2.maxHp, 8, '🟩', '🟥');
  const currentActor = duel.currentTurnId === duel.p1.id ? duel.p1 : duel.p2;

  let txt = `⚔️ *ARENA DE DUELOS INTERATIVA* ⚔️\n`;
  txt += `🥊 *${duel.p1.name}* VS *${duel.p2.name}*\n`;
  txt += `💰 Aposta: ${duel.betDesc}\n`;
  txt += `━━━━━━━━━━━━━━━━━━━━\n`;
  if (lastActionLog) {
    txt += `${lastActionLog}\n━━━━━━━━━━━━━━━━━━━━\n`;
  }
  txt += `❤️ *${duel.p1.name}:* ${Math.max(0, duel.p1.hp)}/${duel.p1.maxHp} HP [${p1Bar}] | 🔷 ${duel.p1.mp}/${duel.p1.maxMp} MP\n`;
  txt += `❤️ *${duel.p2.name}:* ${Math.max(0, duel.p2.hp)}/${duel.p2.maxHp} HP [${p2Bar}] | 🔷 ${duel.p2.mp}/${duel.p2.maxMp} MP\n`;
  txt += `━━━━━━━━━━━━━━━━━━━━\n`;
  txt += `👉 *Vez de @${digits(currentActor.id)}!* (${currentActor.name})\n\n`;
  txt += `Escolhe a tua jogada:\n`;
  txt += `⚔️ *!atacar* (ou *!golpe*) — Ataque com arma (D10)\n`;
  txt += `🛡️ *!defender* (ou *!defesa*) — Reduz 50% de dano e +5 MP\n`;
  txt += `✨ *!magia* (ou *!skill*) — Gasta 10 MP para dano perfurante\n`;
  txt += `🧪 *!item* (ou *!pocao*) — Usa poção do inventário (+35% HP)\n`;
  txt += `🏳️ *!fugir* (ou *!desistir*) — Desiste e perde o combate\n`;
  txt += `━━━━━━━━━━━━━━━━━━━━\n`;
  txt += `⏱️ Tens 60 segundos para responder!`;
  return txt;
}

function handleDuelAccept(msg, groupId, senderId, replyFn) {
  const challenge = getPendingDuelForUser(groupId, senderId);
  if (!challenge) return replyFn(msg, 'ℹ️ Não tens nenhum desafio de duelo pendente.');

  if (activeDuels.has(groupId)) {
    return replyFn(msg, '⚠️ Já existe um duelo a decorrer neste grupo! Aguardem que o combate termine.');
  }

  if (Date.now() > challenge.expiresAt) {
    clearPendingDuel(groupId, challenge);
    return replyFn(msg, '⏱️ O desafio de duelo expirou.');
  }

  try {
    const p1 = db.getIsekaiCharacter(groupId, challenge.challengerId);
    const p2 = db.getIsekaiCharacter(groupId, senderId);

    if (!p1 || !p2) {
      clearPendingDuel(groupId, challenge);
      return replyFn(msg, '❌ Falha ao encontrar as fichas de um dos duelistas. Ambos devem possuir uma personagem criada com !irpg.');
    }

    if (challenge.betType === 'coins' && challenge.betValue > 0) {
      if (p1.coins < challenge.betValue || p2.coins < challenge.betValue) {
        clearPendingDuel(groupId, challenge);
        return replyFn(msg, '❌ Um dos duelistas já não possui moedas suficientes para cobrir a aposta.');
      }
      db.takeIsekaiCoins(groupId, challenge.challengerId, challenge.betValue);
      db.takeIsekaiCoins(groupId, senderId, challenge.betValue);
    } else if (challenge.betType === 'xp' && challenge.betValue > 0) {
      if (p1.xp < challenge.betValue || p2.xp < challenge.betValue) {
        clearPendingDuel(groupId, challenge);
        return replyFn(msg, '❌ Um dos duelistas já não possui XP suficiente para cobrir a aposta.');
      }
    } else if (challenge.betType === 'item' && challenge.betItemKey) {
      const inv1 = db.getIsekaiInventory(groupId, challenge.challengerId);
      const hasIt = inv1.some(i => i.item_id === challenge.betItemKey && i.qty > 0);
      if (!hasIt) {
        clearPendingDuel(groupId, challenge);
        return replyFn(msg, '❌ O desafiante já não possui o item apostado no inventário.');
      }
    }

    const p1Stats = isekai.calculateTotalStats(p1);
    const p2Stats = isekai.calculateTotalStats(p2);

    // Quem tiver maior agilidade joga primeiro
    const firstId = p1Stats.agi !== p2Stats.agi
      ? (p1Stats.agi > p2Stats.agi ? challenge.challengerId : senderId)
      : (Math.random() < 0.5 ? challenge.challengerId : senderId);

    const duel = {
      groupId,
      challengerId: challenge.challengerId,
      challengerName: challenge.challengerName,
      targetId: challenge.targetId,
      targetName: challenge.targetName,
      betType: challenge.betType,
      betValue: challenge.betValue,
      betItemKey: challenge.betItemKey,
      betDesc: challenge.betDesc,
      p1: {
        id: challenge.challengerId,
        name: challenge.challengerName,
        maxHp: p1Stats.maxHp,
        hp: p1Stats.maxHp,
        maxMp: p1Stats.maxMp,
        mp: p1Stats.maxMp,
        stats: p1Stats,
        defending: false
      },
      p2: {
        id: senderId,
        name: challenge.targetName,
        maxHp: p2Stats.maxHp,
        hp: p2Stats.maxHp,
        maxMp: p2Stats.maxMp,
        mp: p2Stats.maxMp,
        stats: p2Stats,
        defending: false
      },
      currentTurnId: firstId,
      turnNumber: 1,
      timeoutTimer: null
    };

    activeDuels.set(groupId, duel);
    clearPendingDuel(groupId, challenge);
    resetDuelTimeout(duel, replyFn);

    const firstPlayerName = firstId === duel.p1.id ? duel.p1.name : duel.p2.name;
    const startMsg = `⚔️ *O DESAFIO FOI ACEITE! DUELO INICIADO!* ⚔️\n▫️ Primeiro a agir (maior agilidade): *${firstPlayerName}*!`;
    return replyFn(msg, formatDuelTurnMessage(duel, startMsg));
  } catch (err) {
    console.error('[DUELO] Erro ao iniciar duelo:', err);
    return replyFn(msg, `❌ Ocorreu um erro ao processar o duelo: ${err.message}`);
  }
}

async function handleDuelAction(msg, groupId, senderId, action, replyFn) {
  const duel = activeDuels.get(groupId);
  if (!duel) {
    return replyFn(msg, `ℹ️ Não estás em nenhum duelo ativo. Usa *!duelo @jogador* para desafiar alguém!`);
  }

  const sDigits = digits(senderId);
  const isP1 = senderId === duel.p1.id || (sDigits && digits(duel.p1.id) === sDigits);
  const isP2 = senderId === duel.p2.id || (sDigits && digits(duel.p2.id) === sDigits);

  if (!isP1 && !isP2) {
    return replyFn(msg, `⚔️ Está a decorrer um duelo entre *${duel.p1.name}* e *${duel.p2.name}*. Aguarda que termine!`);
  }

  const isCurrentTurn = senderId === duel.currentTurnId || (sDigits && digits(duel.currentTurnId) === sDigits);
  if (!isCurrentTurn) {
    const actor = (duel.currentTurnId === duel.p1.id || digits(duel.p1.id) === digits(duel.currentTurnId)) ? duel.p1 : duel.p2;
    return replyFn(msg, `⏳ Não é a tua vez! Aguarda a jogada de *${actor.name}* (@${digits(actor.id)}).`);
  }

  const actor = (duel.currentTurnId === duel.p1.id || digits(duel.p1.id) === digits(duel.currentTurnId)) ? duel.p1 : duel.p2;
  const target = actor === duel.p1 ? duel.p2 : duel.p1;
  let actionLog = '';

  const act = String(action || '').toLowerCase().trim();

  if (['atacar', 'golpe', 'atk', 'a'].includes(act)) {
    const d10 = Math.floor(Math.random() * 10) + 1;
    let multiplier = 1.0;
    let desc = 'Golpe Normal';
    if (d10 === 1) {
      multiplier = 0;
      desc = 'Falha Crítica! Golpe errou o alvo';
    } else if (d10 <= 3) {
      multiplier = 0.7;
      desc = 'Golpe Fraco';
    } else if (d10 <= 7) {
      multiplier = 1.0;
      desc = 'Golpe Preciso';
    } else if (d10 <= 9) {
      multiplier = 1.35;
      desc = 'Golpe Forte';
    } else {
      multiplier = 1.75;
      desc = '💥 CRÍTICO SUPREMO!';
    }

    let defVal = Math.floor(target.stats.def * 0.45);
    if (target.defending) {
      defVal = Math.floor(target.stats.def * 1.1);
    }
    let dmg = Math.max(5, Math.floor((actor.stats.atk - defVal) * multiplier));
    if (multiplier === 0) dmg = 0;

    if (target.defending && dmg > 0) {
      dmg = Math.max(1, Math.floor(dmg * 0.5));
      target.defending = false;
    }

    target.hp -= dmg;
    actionLog = `🗡️ *${actor.name}* atacou! (Dado D10: [${d10}] — ${desc})\n💥 Dano causado: *${dmg}* em ${target.name}!`;

  } else if (['defender', 'defesa', 'def', 'd'].includes(act)) {
    actor.defending = true;
    actor.mp = Math.min(actor.maxMp, actor.mp + 5);
    actionLog = `🛡️ *${actor.name}* assumiu postura defensiva!\nO próximo dano sofrido será reduzido em 50% e recuperou +5 MP (${actor.mp}/${actor.maxMp} MP)!`;

  } else if (['magia', 'habilidade', 'skill', 'm'].includes(act)) {
    if (actor.mp < 10) {
      return replyFn(msg, `⚠️ *Mana insuficiente!* Tens apenas ${actor.mp}/10 MP. Usa *!atacar* ou *!defender* para recuperar MP.`);
    }
    actor.mp -= 10;
    const d10 = Math.floor(Math.random() * 10) + 1;
    let multiplier = 1.0;
    if (d10 === 1) multiplier = 0.6;
    else if (d10 >= 8) multiplier = 1.45;

    let dmg = Math.max(15, Math.floor((actor.stats.atk * 1.45 - Math.floor(target.stats.def * 0.25)) * multiplier));
    if (target.defending) {
      dmg = Math.max(5, Math.floor(dmg * 0.6));
      target.defending = false;
    }
    target.hp -= dmg;
    actionLog = `✨ *${actor.name}* lançou uma magia arcana! (-10 MP | Dado D10: [${d10}])\n⚡ Dano mágico causado: *${dmg}* perfurando a defesa de ${target.name}!`;

  } else if (['item', 'pocao', 'cura'].includes(act)) {
    const inv = db.getIsekaiInventory(groupId, actor.id);
    const potion = inv.find(i => (i.item_id === 'pocao_vida_p' || i.item_id === 'pocao_vida_g' || i.item_id === 'pocao') && i.qty > 0);
    if (!potion) {
      return replyFn(msg, `⚠️ Não tens poções de vida no teu inventário! Escolhe outra ação (*!atacar*, *!defender*, *!magia*).`);
    }
    db.removeIsekaiItem(groupId, actor.id, potion.item_id, 1);
    const heal = Math.floor(actor.maxHp * 0.35);
    actor.hp = Math.min(actor.maxHp, actor.hp + heal);
    actionLog = `🧪 *${actor.name}* consumiu 1x *${potion.item_id}* do inventário!\n💚 Curou +${heal} HP (+HP atual: ${actor.hp}/${actor.maxHp})!`;

  } else if (['fugir', 'desistir', 'render'].includes(act)) {
    target.hp = target.hp;
    actor.hp = 0;
    actionLog = `🏳️ *${actor.name}* rendeu-se e abandonou a arena de combate!`;

  } else {
    return replyFn(msg, `⚠️ Ação inválida. Opções: *!atacar*, *!defender*, *!magia*, *!item*, *!fugir*.`);
  }

  // Verificar se o combate terminou
  if (target.hp <= 0 || actor.hp <= 0) {
    const winner = target.hp <= 0 ? actor : target;
    const loser = target.hp <= 0 ? target : actor;
    clearActiveDuel(groupId);

    const prizeMsg = awardDuelPrize(duel, winner, loser, groupId);

    const victoryText = `⚔️ *FINAL DE DUELO — VITÓRIA ÉPICA!* ⚔️\n━━━━━━━━━━━━━━━━━━━━\n${actionLog}\n━━━━━━━━━━━━━━━━━━━━\n💀 *${loser.name}* caiu em combate (0 HP)!\n🏆 *GRANDE VENCEDOR:* *${winner.name}*! 👑\n${prizeMsg}\n▫️ XP de combate: +45 XP vencedor | +15 XP derrotado.`;
    return replyFn(msg, victoryText);
  }

  // Passar o turno ao oponente
  duel.currentTurnId = target.id;
  duel.turnNumber++;
  resetDuelTimeout(duel, replyFn);

  const turnMessage = formatDuelTurnMessage(duel, actionLog);
  return replyFn(msg, turnMessage);
}

async function handleSetIsekaiAvatarCommand(msg, groupId, senderId, replyFn) {
  const cleanId = digits(senderId) || String(senderId).replace(/[^a-zA-Z0-9]/g, '');
  const cleanGroup = digits(groupId) || String(groupId).replace(/[^a-zA-Z0-9]/g, '');

  let targetMsg = msg;
  if (!msg.hasMedia && msg.hasQuotedMsg) {
    try {
      targetMsg = await msg.getQuotedMessage();
    } catch {}
  }

  if (!targetMsg || !targetMsg.hasMedia) {
    return replyFn(msg, `🖼️ *FOTO DA PERSONAGEM ISEKAI RPG*\nEnvia uma imagem com a legenda *!setfotoheroi* ou responde a uma imagem com *!setfotoheroi*.\nEssa foto será enviada na tua ficha (*!heroi*)!\n\n💡 *Nota:* Esta foto é exclusiva da tua personagem Isekai e não altera o teu perfil normal de economia.`);
  }

  try {
    const media = await targetMsg.downloadMedia();
    if (!media || !media.mimetype?.startsWith('image/')) {
      return replyFn(msg, '❌ Ficheiro inválido. Envia uma imagem nos formatos JPEG ou PNG.');
    }

    const avatarsDir = path.join(__dirname, '..', 'data', 'user_avatars_isekai');
    if (!fs.existsSync(avatarsDir)) {
      fs.mkdirSync(avatarsDir, { recursive: true });
    }

    const filePath = path.join(avatarsDir, `${cleanGroup}_${cleanId}.jpg`);
    const buffer = Buffer.from(media.data, 'base64');
    fs.writeFileSync(filePath, buffer);

    db.setIsekaiAvatar(groupId, senderId, filePath);
    return replyFn(msg, `✅ *FOTO DA PERSONAGEM ISEKAI ATUALIZADA!*\nA imagem do teu herói foi gravada e aparecerá sempre que usares *!heroi*!\n(O teu perfil normal de economia permanece inalterado).`);
  } catch (err) {
    return replyFn(msg, `❌ Ocorreu um erro ao guardar a foto da personagem: ${err.message}`);
  }
}

async function handleDeleteIsekaiAvatarCommand(msg, groupId, senderId, replyFn) {
  const cur = db.getIsekaiAvatar(groupId, senderId);
  if (!cur) {
    return replyFn(msg, 'ℹ️ Não tens nenhuma foto de personagem Isekai configurada.');
  }

  try {
    if (fs.existsSync(cur)) fs.unlinkSync(cur);
  } catch {}

  db.deleteIsekaiAvatar(groupId, senderId);
  return replyFn(msg, '🗑️ *FOTO DA PERSONAGEM ISEKAI REMOVIDA!*\nA imagem da tua ficha de RPG foi removida com sucesso.');
}

function handleDuelRefuse(msg, groupId, senderId, replyFn) {
  const challenge = getPendingDuelForUser(groupId, senderId);
  if (!challenge) return replyFn(msg, 'ℹ️ Não tens nenhum desafio de duelo pendente.');

  clearPendingDuel(groupId, challenge);
  return replyFn(msg, `🏳️ *DESAFIO RECUSADO.*\nO combate contra *${challenge.challengerName}* foi cancelado e as apostas liberadas.`);
}

module.exports = {
  handleIsekaiCommands,
  sendIsekaiMenu
};
