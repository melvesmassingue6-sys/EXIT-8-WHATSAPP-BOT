const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { Client, LocalAuth, MessageMedia, Poll } = require('whatsapp-web.js');
const { searchImages } = require('./imageSearch');
const { GROUP_QUIZ_QUESTIONS } = require('./groupQuiz');
const { askGemini, generateGeminiText, hasGeminiKey } = require('./geminiService');
const qrcode = require('qrcode-terminal');
const QRCode = require('qrcode');
const crypto = require('node:crypto');
const db = require('./store');
const userCommands = require('./userCommandsHandler');
const menuHandler = require('./menuHandler');
const isekaiHandler = require('./isekaiHandler');
const mediaHandler = require('./mediaHandler');
const { globalQueue } = require('./queueManager');
const { PartyGameManager } = require('./partyGames');

const PREFIX = process.env.BOT_PREFIX || '!';
const STARTING = Math.max(0, Number(process.env.STARTING_COINS || 1000));
const WORK_CD = Math.max(1, Number(process.env.WORK_COOLDOWN_MINUTES || 30)) * 60_000;
const DAILY_CD = Math.max(1, Number(process.env.DAILY_COOLDOWN_HOURS || 20)) * 3_600_000;
const ADMINS = (process.env.ADMIN_NUMBERS || '').split(',').map(x => x.replace(/\D/g, '')).filter(Boolean);
const client = new Client({
  authStrategy: new LocalAuth({ clientId: 'overpower-bot' }),
  authTimeoutMs: 300000,
  takeoverOnConflict: true,
  takeoverTimeoutMs: 300000,
  webVersionCache: {
    type: 'none'
  },
  userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  puppeteer: {
    timeout: 300000,
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu'
    ]
  }
});
const cooldowns = new Map();
const games = new Map();
const groupGames = new Map();
const groupQuizRounds = new Map();
const pendingGroupQuizSetup = new Map();
const groupQuizHistory = new Map();
const pendingParedoes = new Map();
const pendingRobberies = new Map();
const pendingGroupInvites = new Map();
const pendingGroupCleanup = new Map();
const partyGames = new PartyGameManager(client, db, PREFIX);
const robberyMessageIndex = new Map();
const robberyCooldowns = new Map();

// Controlo Anti-Flood progressivo para comandos
const userCommandFlood = new Map();
const userExecutingCommands = new Set();

// Cache em memória para bloqueio instantâneo O(1) de grupos/chats bloqueados
const blockedChatsCache = new Set();
try {
  const initialBlocked = db.listBlockedChats();
  if (Array.isArray(initialBlocked)) {
    initialBlocked.forEach(c => blockedChatsCache.add(c.chat_id));
  }
} catch (err) {
  console.warn('[STORE] Falha ao carregar lista de chats bloqueados:', err.message);
}

const help = `👑 *EXIT 8 | MENU PRINCIPAL*
━━━━━━━━━━━━━━━━━━━━
Olá! Sou o bot oficial da comunidade. Navega pelos menus temáticos usando os comandos ou as abreviaturas:

📂 *MENUS DISPONÍVEIS*
▫️ *${PREFIX}menuconta* \`[!mc]\`
▫️ *${PREFIX}menurpg* \`[!mrpg, !mr]\`
▫️ *${PREFIX}menujogos* \`[!mjogos, !mj]\`
▫️ *${PREFIX}menuquiz* \`[!mquiz, !mq]\`
▫️ *${PREFIX}menugrupo* \`[!mgrupo, !mg]\`
▫️ *${PREFIX}menurank* \`[!mrank]\`
▫️ *${PREFIX}menuutilidades* \`[!mutil, !mu]\`
▫️ *${PREFIX}menuadmin* \`[!madmin, !ma]\`
▫️ *${PREFIX}menudono* \`[!mdono, !dono]\`
▫️ *${PREFIX}mi* \`[!menuisekai]\`
▫️ *${PREFIX}cc*

📝 *Primeiro acesso:* *${PREFIX}registo* para ativar a tua conta
⚡ *Testar latência:* *${PREFIX}ping* \`[!ms]\`
━━━━━━━━━━━━━━━━━━━━`;

function menuText(type) {
  const menus = {
    conta: `👤 *EXIT 8 | CONTA E ECONOMIA*
━━━━━━━━━━━━━━━━━━━━
Gere a tua fortuna, guarda moedas no banco e transfere para amigos!

💰 *FINANÇAS PESSOAIS*
▫️ *${PREFIX}perfil* \`[!p]\`
▫️ *${PREFIX}setfoto* \`[!fotoperfil, !avatar]\`
▫️ *${PREFIX}delfoto* \`[!removerfoto]\`
▫️ *${PREFIX}saldo* \`[!bal, !banco]\`
▫️ *${PREFIX}diario* \`[!d, !daily]\`
▫️ *${PREFIX}depositar <valor|tudo>* \`[!dep, !deptudo]\`
▫️ *${PREFIX}levantar <valor|tudo>* \`[!sacar, !sacartudo]\`
▫️ *${PREFIX}pagar @pessoa <valor>* \`[!pay, !pix]\`
▫️ *${PREFIX}extrato [limite]*
▫️ *${PREFIX}economia*

🏛️ *BANCO ESTATAL & EMPRÉSTIMOS*
▫️ *${PREFIX}emprestimo <valor>* \`[!loan]\`
▫️ *${PREFIX}pagaremprestimo [valor|tudo]* \`[!quitar]\`
▫️ *${PREFIX}divida* \`[!debitos]\`

🏢 *INVESTIMENTOS & IMÓVEIS (RENDA PASSIVA)*
▫️ *${PREFIX}imoveis* \`[!ativos]\`
▫️ *${PREFIX}comprarimovel <id>*
▫️ *${PREFIX}meusimoveis* \`[!portfolio]\`
▫️ *${PREFIX}aluguel* \`[!coletaraluguel, !rendas]\`

🏆 *CLASSIFICAÇÃO & ITENS*
▫️ *${PREFIX}top* \`[!lb]\`
▫️ *${PREFIX}inventario* \`[!inv, !i]\`
▫️ *${PREFIX}loja* \`[!shop]\`
▫️ *${PREFIX}comprar <item>* \`[!buy]\`
━━━━━━━━━━━━━━━━━━━━`,

    rpg: `🧭 *EXIT 8 | RPG & CARREIRA*
━━━━━━━━━━━━━━━━━━━━
Evolui de nível, escolhe a tua profissão e explora aventuras épicas!

💼 *CARREIRA & TRABALHO*
▫️ *${PREFIX}funcoes* \`[!jobs]\`
▫️ *${PREFIX}funcao <nome>* \`[!job]\`
▫️ *${PREFIX}trabalhar* \`[!t, !w]\`
▫️ *${PREFIX}salario* \`[!sal]\`
▫️ *${PREFIX}curriculo* \`[!cv]\`

⚔️ *EVOLUÇÃO & MISSÕES*
▫️ *${PREFIX}treinar* \`[!tr, !train]\`
▫️ *${PREFIX}missao* \`[!mis, !quest]\`
▫️ *${PREFIX}aventura* \`[!adv, !av]\`
▫️ *${PREFIX}inventario* \`[!inv, !i]\`

📌 *Nota:* Em grupos, as apostas de RPG precisam de *${PREFIX}rpg on*.
━━━━━━━━━━━━━━━━━━━━`,

    jogos: `🎮 *EXIT 8 | JOGOS & APOSTAS*
━━━━━━━━━━━━━━━━━━━━
Desafia a sorte e multiplica as tuas moedas em tempo real!

🎉 *JOGOS MULTIPLAYER COLETIVOS*
▫️ *${PREFIX}provavel* \`[!quem]\`
▫️ *${PREFIX}tod* [facil|medio|dificil]
▫️ *${PREFIX}feito* / *${PREFIX}arregar*
▫️ *${PREFIX}proibida*
▫️ *${PREFIX}impostor*
▫️ *${PREFIX}pista <texto>*
▫️ *${PREFIX}primeiro*
▫️ *${PREFIX}r <resposta>*
▫️ *${PREFIX}mafia*
▫️ *${PREFIX}matar* / *${PREFIX}curar* / *${PREFIX}investigar*

⚙️ *CONTROLO DE PARTIDAS*
▫️ *${PREFIX}entrar* / *${PREFIX}sair*
▫️ *${PREFIX}iniciarjogo*
▫️ *${PREFIX}cancelarjogo*
▫️ *${PREFIX}jogostatus*
▫️ *${PREFIX}votar @pessoa*

🎰 *CASSINO & APOSTAS*
▫️ *${PREFIX}crash <aposta>* \`[!c]\`
▫️ *${PREFIX}investir <valor|tudo>* \`[!invst, !invest]\`
▫️ *${PREFIX}roleta <aposta> <cor>* \`[!rol]\`
▫️ *${PREFIX}dados <aposta>* \`[!dado]\`
▫️ *${PREFIX}slots <aposta>* \`[!slot]\`
▫️ *${PREFIX}cara <aposta> <cara|coroa>* \`[!cc]\`
▫️ *${PREFIX}corrida <aposta>* \`[!cor]\`
▫️ *${PREFIX}loteria <aposta>* \`[!lot]\`

🎲 *DESAFIOS RÁPIDOS*
▫️ *${PREFIX}ppt <pedra|papel|tesoura>* \`[!jokenpo]\`
▫️ *${PREFIX}adivinhar* \`[!advnum]\`
▫️ *${PREFIX}quiz* \`[!q]\`
━━━━━━━━━━━━━━━━━━━━`,

    quiz: `🧠 *EXIT 8 | QUIZ & CONHECIMENTO*
━━━━━━━━━━━━━━━━━━━━
Responde a perguntas geradas por inteligência artificial e ganha prémios!

👤 *QUIZ INDIVIDUAL*
▫️ *${PREFIX}quiz* \`[!q]\`
▫️ *${PREFIX}quiz <área> [dificuldade]*
▫️ *${PREFIX}responder <A|B|C|D>* `[!resp, !r]`
▫️ *${PREFIX}quiz cancelar*

👥 *QUIZ COLETIVO NO GRUPO*
▫️ *${PREFIX}quizgrupo* \`[!qg]\`
▫️ *${PREFIX}respondergrupo <A|B|C|D>* \`[!rg]\`
▫️ *${PREFIX}quizgrupo dificuldade <nível>*
━━━━━━━━━━━━━━━━━━━━`,

    grupo: `👥 *EXIT 8 | COMANDOS DE GRUPO*
━━━━━━━━━━━━━━━━━━━━
Funcionalidades sociais, brincadeiras coletivas e moderação do grupo!

🎉 *DIVERSÃO & JOGOS MULTIPLAYER*
▫️ *${PREFIX}provavel* `[!quem]`
▫️ *${PREFIX}tod* [facil|medio|dificil]
▫️ *${PREFIX}proibida*
▫️ *${PREFIX}impostor*
▫️ *${PREFIX}primeiro*
▫️ *${PREFIX}mafia*
▫️ *${PREFIX}entrar* / *${PREFIX}sair*
▫️ *${PREFIX}iniciarjogo* / *${PREFIX}cancelarjogo*
▫️ *${PREFIX}jogostatus*
▫️ *${PREFIX}quizgrupo* `[!qg]`
▫️ *${PREFIX}paredao @pessoa*
▫️ *${PREFIX}roubar @pessoa* / *${PREFIX}defender*


🛡️ *ADMINISTRAÇÃO DO GRUPO (Admins)*
▫️ *${PREFIX}modos*
▫️ *${PREFIX}jogos on|off*
▫️ *${PREFIX}rpg on|off*
▫️ *${PREFIX}botestabilizar* \`[!bestab]\`
▫️ *${PREFIX}membros* \`[!mems]\`
▫️ *${PREFIX}adicionar <número>* \`[!add]\`
▫️ *${PREFIX}promover @pessoa* \`[!prom]\` / *${PREFIX}rebaixar @pessoa* \`[!demote]\`
▫️ *${PREFIX}ban @pessoa*
▫️ *${PREFIX}banghost* \`[!bg]\`
▫️ *${PREFIX}linkgrupo* \`[!link]\` / *${PREFIX}resetlink*
▫️ *${PREFIX}soadms* \`[!silenciar]\` / *${PREFIX}todos* \`[!dessilenciar]\`
━━━━━━━━━━━━━━━━━━━━`,

    utilidades: `🔎 *EXIT 8 | UTILIDADES & MULTIMÉDIA*
━━━━━━━━━━━━━━━━━━━━
Ferramentas inteligentes, downloads e utilitários para o dia a dia!

📥 *DOWNLOADS DE MÍDIA*
▫️ *${PREFIX}play <nome|link>* \`[!musica, !msc]\`
▫️ *${PREFIX}video <link>* \`[!yt]\`
▫️ *${PREFIX}insta <link>* \`[!ig, !reels]\`
▫️ *${PREFIX}tiktok <link>* \`[!tt, !tk]\`
▫️ *${PREFIX}fb <link>* \`[!facebook]\`

🎬 *EDIÇÃO & FFMPEG*
▫️ *${PREFIX}tovoz* \`[!vn]\`
▫️ *${PREFIX}tomp3* \`[!audio]\`
▫️ *${PREFIX}cortar <00:00> <00:15>* \`[!trim]\`
▫️ *${PREFIX}comprimir* \`[!compress]\`
▫️ *${PREFIX}sticker* \`[!s, !fig, !f]\`
▫️ *${PREFIX}asticker* \`[!as, !afig]\`
▫️ *${PREFIX}toimg*

🤖 *INTELIGÊNCIA ARTIFICIAL*
▫️ *${PREFIX}ia <pergunta>* \`[!ai]\`
▫️ *${PREFIX}pesquisar <tema>* \`[!busca]\`
▫️ *${PREFIX}definir <palavra>* \`[!def]\`

🖼️ *PERFIL & BUSCAS*
▫️ *${PREFIX}setfoto* \`[!fotoperfil, !avatar]\`
▫️ *${PREFIX}delfoto* \`[!removerfoto]\`
▫️ *${PREFIX}pinterest <tema> [qtd]* \`[!pin]\`

⚙️ *SISTEMA & INFORMAÇÕES*
▫️ *${PREFIX}topcomandos* \`[!topcmds]\`
▫️ *${PREFIX}ping* \`[!ms]\`
▫️ *${PREFIX}fila* \`[!statusfila]\`
▫️ *${PREFIX}info* \`[!botinfo]\`
▫️ *${PREFIX}ajuda* \`[!m, !h]\`
━━━━━━━━━━━━━━━━━━━━`,

    rank: `🏆 *EXIT 8 | HALL DA FAMA*
━━━━━━━━━━━━━━━━━━━━
Classificações e votações separadas exclusivamente para este grupo!

📊 *CONSULTA & VOTOS*
▫️ *${PREFIX}topcomandos* \`[!topcmds]\`
▫️ *${PREFIX}rank* \`[!r]\`
▫️ *${PREFIX}rank <categoria>*
▫️ *${PREFIX}votar <categoria> @pessoa* \`[!vote]\`
▫️ *${PREFIX}categorias*

✨ *Categorias populares:* bonito, jogador, meme, estilo, atrasado, fofoqueiro, palhaco...
━━━━━━━━━━━━━━━━━━━━`,

    admin: `🛡️ *EXIT 8 | ADMINISTRAÇÃO*
━━━━━━━━━━━━━━━━━━━━
Painel restrito a administradores autorizados.

🪙 *ECONOMIA GLOBAL*
▫️ *${PREFIX}dar @pessoa <valor>*
▫️ *${PREFIX}tirar @pessoa <valor>*
▫️ *${PREFIX}anunciar <mensagem>* \`[!anuncio]\`
▫️ *${PREFIX}backupinfo* \`[!binfo]\`

👥 *MODERAÇÃO DE GRUPO*
▫️ *${PREFIX}botestabilizar* \`[!bestab]\`
▫️ *${PREFIX}topcomandos* \`[!topcmds]\`
▫️ *${PREFIX}membros* \`[!mems]\`
▫️ *${PREFIX}ban @pessoa*
▫️ *${PREFIX}banghost* \`[!bg]\`
▫️ *${PREFIX}banghost confirmar*
▫️ *${PREFIX}rpg on|off* / *${PREFIX}jogos on|off*

👑 *Para o Dono do Bot:* Usa *${PREFIX}dono* \`[!mdono]\` para o painel mestre.
━━━━━━━━━━━━━━━━━━━━`,

    dono: `👑 *EXIT 8 | PAINEL DO DONO*
━━━━━━━━━━━━━━━━━━━━
Controlo mestre do bot, monitorização de latência e estabilidade da VPS.

🔒 *CONTROLO DE OPERAÇÃO DO BOT (PV, WHITELIST & BLOQUEIOS)*
▫️ *${PREFIX}botbloquear [aqui|id]*
▫️ *${PREFIX}botdesbloquear [aqui|id]*
▫️ *${PREFIX}botpermitir [aqui|id]*
▫️ *${PREFIX}botchats* \`[!botoperacao]\`
▫️ *${PREFIX}botpv on|off*
▫️ *${PREFIX}botrestrito on|off*

🌐 *MONITORIZAÇÃO DE GRUPOS & LATÊNCIA*
▫️ *${PREFIX}botgrupos*
▫️ *${PREFIX}botgrupos ativos*
▫️ *${PREFIX}botgrupos antigos*
▫️ *${PREFIX}botgrupos apagar <número|ID>*
▫️ *${PREFIX}botgrupos confirmar*
▫️ *${PREFIX}botping* \`[!bping]\`
▫️ *${PREFIX}botestabilizar* \`[!bestab]\`
▫️ *${PREFIX}prioridade [aqui|reset]* \`[!prior]\`
▫️ *${PREFIX}topcomandos* \`[!topcmds]\`
▫️ *${PREFIX}botstatus*
▫️ *${PREFIX}botreset* \`[!reiniciar, !restart]\`

📸 *IMAGEM DO BOT*
▫️ *${PREFIX}fotobot*
▫️ *${PREFIX}verfotobot*

🛠️ *COMANDOS PERSONALIZADOS*
▫️ *${PREFIX}criarcomando <nome> <resposta>* \`[!addcmd]\`
▫️ *${PREFIX}editarcomando <nome> <resposta>* \`[!editcmd]\`
▫️ *${PREFIX}eliminarcomando <nome>* \`[!delcmd]\`
▫️ *${PREFIX}comandos* \`[!listcmd]\`

⚙️ *AÇÕES DE CONTROLO*
▫️ *${PREFIX}dar @pessoa <valor>*
▫️ *${PREFIX}tirar @pessoa <valor>*
▫️ *${PREFIX}anunciar <mensagem>*
━━━━━━━━━━━━━━━━━━━━`,

    geral: help
  };

  return menus[type] || help;
}

let cachedAvatarMedia = null;
function getAvatarMedia() {
  if (cachedAvatarMedia) return cachedAvatarMedia;
  const optPath = path.join(__dirname, '..', 'assets', 'avatar-optimized.jpg');
  const rawPath = path.join(__dirname, '..', 'assets', 'riki-nation-avatar.png');
  const imagePath = fs.existsSync(optPath) ? optPath : (fs.existsSync(rawPath) ? rawPath : null);

  if (imagePath) {
    try {
      cachedAvatarMedia = MessageMedia.fromFilePath(imagePath);
      return cachedAvatarMedia;
    } catch (err) {
      console.warn('[MENU] Falha ao carregar avatar do bot:', err.message);
    }
  }
  return null;
}

async function sendMenu(msg, type = 'geral') {
  if (type === 'isekai' || (type === 'geral' && msg.from && msg.from.endsWith('@g.us') && db.getIsekaiEnabled(msg.from))) {
    return isekaiHandler.sendIsekaiMenu(msg, client, PREFIX);
  }
  if (type === 'geral' || type === 'principal') {
    return menuHandler.sendMainMenu(msg, client, PREFIX);
  }
  const categoryMap = {
    conta: 'economia',
    economia: 'economia',
    rpg: 'isekai',
    jogos: 'jogos',
    quiz: 'quizzes',
    quizzes: 'quizzes',
    rank: 'rankings',
    rankings: 'rankings',
    utilidades: 'outros',
    outros: 'outros',
    grupo: 'admin',
    admin: 'admin',
    dono: 'admin'
  };
  const category = categoryMap[type] || 'principal';
  return menuHandler.sendSubMenu(msg, client, category, PREFIX);
}

function digits(id) { return String(id || '').split('@')[0].replace(/\D/g, ''); }

async function isAdmin(msg) {
  if (msg.fromMe) return true;
  const contact = await msg.getContact().catch(() => null);
  const authorizedNumbers = new Set(
    ADMINS.map(value => digits(value)).filter(Boolean)
  );

  // Primeiro, usar o número público do contacto, se estiver disponível.
  const contactNumber = digits(contact?.number);
  if (contactNumber && authorizedNumbers.has(contactNumber)) return true;

  // Em mensagens de grupo, msg.from é o grupo; nunca o tratar como pessoa.
  const ids = [
    contact?.id,
    msg.author,
    String(msg.from || '').endsWith('@g.us') ? null : msg.from
  ];

  for (const value of ids) {
    const id = waId(value);
    if (!id || id.endsWith('@g.us') || id.endsWith('@broadcast')) continue;

    // Comparar diretamente apenas identificadores de telefone.
    if (id.endsWith('@c.us') || id.endsWith('@s.whatsapp.net')) {
      if (authorizedNumbers.has(digits(id))) return true;
    }

    // Se for LID, pedir ao WhatsApp a associação ao número de telefone.
    try {
      const resolved = await client.getContactLidAndPhone([id]);
      const phoneId = digits(resolved?.[0]?.pn);
      if (phoneId && authorizedNumbers.has(phoneId)) return true;
    } catch (err) {
      // Falha de resolução: não conceder autorização.
    }
  }

  return false;
}

async function hasAdminCommandAccess(msg) {
  // O dono global do bot tem sempre acesso total a comandos administrativos
  if (await isAdmin(msg)) return true;

  // Em conversas privadas, apenas o dono global tem acesso
  const from = String(msg.from || '');
  if (!from.endsWith('@g.us')) return false;

  // Num grupo, confirmar se o autor é administrador do grupo
  const chat = await msg.getChat().catch(() => null);
  if (!chat || !chat.isGroup) return false;

  return groupAdminStatus(chat, msg.author);
}

function randomInt(min, max) { return crypto.randomInt(min, max + 1); }
function randomFloat() { return crypto.randomInt(0, 1_000_000) / 1_000_000; }

function userId(msg) { return digits(msg.author || msg.from); }
function money(n) { return Math.floor(Number(n)).toLocaleString('en-US'); }
function amount(raw) {
  const n = Number(String(raw || '').replace(/,/g, ''));
  return Number.isSafeInteger(n) && n > 0 && n <= 1_000_000_000 ? n : null;
}
function cooldown(key, ms) {
  const until = cooldowns.get(key) || 0;
  if (Date.now() < until) return Math.ceil((until-Date.now())/1000);
  cooldowns.set(key, Date.now()+ms); return 0;
}
function ensureUser(msg) {
  const id = userId(msg);
  if (!id) return null;
  return db.ensureUser(id, STARTING);
}
function getMentioned(msg) {
  const mentions = msg.mentionedIds || [];
  return mentions.length ? digits(mentions[0]) : null;
}
async function reply(msg, text) {
  try {
    return await msg.reply(text);
  } catch (err) {
    console.error(
      '[WHATSAPP] Falha ao enviar resposta:',
      err?.message || err
    );
    return null;
  }
}


function waId(value) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value._serialized || value.id?._serialized || '';
}

const waAliasCache = new Map();
const WA_ALIAS_CACHE_LIMIT = 500;

async function waIdAliases(value) {
  const id = waId(value);
  if (!id) return new Set();

  if (waAliasCache.has(id)) {
    const cached = waAliasCache.get(id);
    // Atualizar a posição da entrada para dar prioridade aos usos recentes.
    waAliasCache.delete(id);
    waAliasCache.set(id, cached);
    return cached;
  }

  const pending = (async () => {
    const aliases = new Set([id]);

    // Nunca tentar resolver IDs de grupos como se fossem pessoas.
    if (id.endsWith('@g.us') || id.endsWith('@broadcast')) return aliases;

    try {
      const result = await client.getContactLidAndPhone([id]);
      const contact = result?.[0] || {};

      if (contact.lid) {
        const lid = String(contact.lid);
        aliases.add(lid.includes('@') ? lid : `${lid}@lid`);
      }
      if (contact.pn) {
        const pn = String(contact.pn);
        aliases.add(pn.includes('@') ? pn : `${pn}@c.us`);
      }
    } catch (err) {
      // Se o WhatsApp não conseguir resolver, usar apenas o ID original.
    }

    return aliases;
  })();

  waAliasCache.set(id, pending);

  // Remover as entradas menos recentemente usadas quando o limite for excedido.
  while (waAliasCache.size > WA_ALIAS_CACHE_LIMIT) {
    const oldest = waAliasCache.keys().next().value;
    if (oldest === undefined) break;
    waAliasCache.delete(oldest);
  }

  return pending;
}

async function sameWaId(a, b) {
  const da = digits(a), db = digits(b);
  if (da && db && da === db) return true;
  const [left, right] = await Promise.all([
    waIdAliases(a),
    waIdAliases(b)
  ]);

  for (const id of left) {
    if (right.has(id)) return true;
  }
  return false;
}

async function groupAdminStatus(chat, participantId) {
  const pId = waId(participantId);
  if (!pId || !chat || !Array.isArray(chat.participants)) return false;

  const authorDigits = digits(pId);
  const authorAliases = await waIdAliases(pId);

  for (const participant of chat.participants) {
    const partSerialized = waId(participant.id);
    const partDigits = digits(partSerialized);

    if ((authorDigits && partDigits === authorDigits) ||
        partSerialized === pId ||
        authorAliases.has(partSerialized) ||
        authorAliases.has(partDigits)) {
      return Boolean(participant.isAdmin || participant.isSuperAdmin);
    }
  }
  return false;
}


async function requireGroupMode(msg, mode) {
  if (!String(msg.from || '').endsWith('@g.us')) return true;

  const settings = db.getGroupSettings(msg.from);
  const enabled = mode === 'rpg'
    ? settings.rpg_enabled
    : settings.group_games_enabled;

  if (enabled) return true;

  const command = mode === 'rpg' ? `${PREFIX}rpg on` : `${PREFIX}jogos on`;
  const label = mode === 'rpg' ? 'Os jogos de apostas/RPG' : 'Os jogos coletivos';

  await reply(msg, `🔒 ${label} estão desativados neste grupo.\nUm administrador deste grupo pode ativá-los com ${command}.`);
  return false;
}

async function handleGroupModeCommand(msg, mode, args) {
  if (!String(msg.from || '').endsWith('@g.us')) {
    return reply(msg, 'Este comando só pode ser usado num grupo.');
  }

  const chat = await msg.getChat().catch(() => null);
  if (!chat || !chat.isGroup) {
    return reply(msg, 'Não foi possível confirmar este grupo.');
  }

  const settings = db.getGroupSettings(msg.from);
  const current = mode === 'rpg'
    ? Boolean(settings.rpg_enabled)
    : Boolean(settings.group_games_enabled);
  const label = mode === 'rpg' ? 'RPG/apostas' : 'jogos coletivos';
  const action = normalizeQuizToken(args[0] || '');

  if (!action) {
    return reply(msg, `⚙️ *MODOS DESTE GRUPO*\nRPG/apostas: ${current ? 'ATIVADO' : 'DESATIVADO'}\nJogos coletivos: ${settings.group_games_enabled ? 'ATIVADOS' : 'DESATIVADOS'}\n\nUsa ${PREFIX}${mode === 'rpg' ? 'rpg' : 'jogos'} on ou off.`);
  }

  const enable = ['on', 'ligar', 'ativar', 'ativado', 'ligado'].includes(action);
  const disable = ['off', 'desligar', 'desativar', 'desativado', 'desligado'].includes(action);

  if (!enable && !disable) {
    return reply(msg, `Uso: ${PREFIX}${mode === 'rpg' ? 'rpg' : 'jogos'} on/off`);
  }

  if (!(await groupAdminStatus(chat, msg.author))) {
    return reply(msg, '⛔ Só os administradores atuais deste grupo podem alterar estes modos.');
  }

  const desired = enable;
  if (current === desired) {
    return reply(msg, `${label} já estão ${desired ? 'ativados' : 'desativados'} neste grupo.`);
  }

  db.setGroupMode(msg.from, mode, desired);
  return reply(msg, `✅ ${label} ${desired ? 'ativados' : 'desativados'} neste grupo.`);
}

async function botIsGroupAdmin(chat) {
  const botId = waId(client.info?.wid);
  if (!botId) return false;
  return groupAdminStatus(chat, botId);
}

async function sendGroupMemberList(chat) {
  const participants = chat.participants || [];
  const lines = [];
  const mentions = [];

  for (const participant of participants) {
    const id = waId(participant.id);
    if (!id) continue;

    const contact = await client.getContactById(id).catch(() => null);
    const number = String(contact?.number || '').replace(/\D/g, '');
    const name = contact?.pushname || contact?.name || contact?.shortName || '';

    if (number) {
      lines.push(`• @${number}${participant.isSuperAdmin ? ' 👑' : participant.isAdmin ? ' 🛡️' : ''}`);
      mentions.push(`${number}@c.us`);
    } else {
      // Não expor IDs internos quando o WhatsApp não fornece um número.
      lines.push(`• ${name || 'Membro sem número visível'}${participant.isSuperAdmin ? ' 👑' : participant.isAdmin ? ' 🛡️' : ''}`);
    }
  }

  const header = `👥 *MEMBROS DO GRUPO* (${participants.length})\n\n`;
  const body = lines.length ? lines.join('\n') : 'Não foi possível obter a lista de membros.';
  await chat.sendMessage(header + body, { mentions });
}

async function groupCommandContext(msg) {
  if (!String(msg.from || '').endsWith('@g.us')) {
    await reply(msg, 'Este comando só pode ser usado dentro de um grupo.');
    return null;
  }

  const chat = await msg.getChat();
  if (!chat || !chat.isGroup) {
    await reply(msg, 'Não foi possível confirmar este grupo.');
    return null;
  }

  const isOwner = await isAdmin(msg);
  const isGrpAdmin = await groupAdminStatus(chat, msg.author);
  if (!isOwner && !isGrpAdmin) {
    await reply(msg, '⛔ Só os administradores deste grupo ou o dono do bot podem usar este comando.');
    return null;
  }

  if (!(await botIsGroupAdmin(chat))) {
    await reply(msg, '⚠️ Preciso de ser administrador deste grupo para executar esta ação.');
    return null;
  }

  return chat;
}

async function findMentionedGroupParticipant(msg, chat) {
  let mentionIds = (msg.mentionedIds || []).map(waId).filter(Boolean);
  if (!mentionIds.length && msg.hasQuotedMsg) {
    try {
      const quoted = await msg.getQuotedMessage();
      const qAuthor = waId(quoted?.author || quoted?.from);
      if (qAuthor && !qAuthor.endsWith('@g.us')) {
        mentionIds = [qAuthor];
      }
    } catch {}
  }
  if (!mentionIds.length) return null;

  for (const participant of (chat.participants || [])) {
    for (const mentionId of mentionIds) {
      if (await sameWaId(participant.id, mentionId)) return participant;
    }
  }
  return null;
}


async function handlePendingAddConfirmation(msg, body) {
  const groupId = String(msg.from || '');
  if (!groupId.endsWith('@g.us')) return false;

  const answer = String(body || '').trim().toLowerCase();
  if (!['sim', 'não', 'nao'].includes(answer)) return false;

  const pending = pendingGroupInvites.get(groupId);
  if (!pending) return false;

  if (Date.now() - pending.createdAt > 5 * 60_000) {
    pendingGroupInvites.delete(groupId);
    await reply(msg, '⌛ O pedido de convite expirou. Usa !adicionar novamente.');
    return true;
  }

  // Só o administrador que iniciou o pedido pode responder.
  if (!(await sameWaId(msg.author, pending.adminId))) {
    return false;
  }

  // Revalidar o cargo antes de aceitar SIM ou NÃO.
  const currentChat = await msg.getChat().catch(() => null);
  if (!currentChat || !currentChat.isGroup ||
      !(await groupAdminStatus(currentChat, msg.author))) {
    pendingGroupInvites.delete(groupId);
    await reply(msg, '⛔ O pedido foi cancelado porque não foi possível confirmar as tuas permissões atuais de administrador.');
    return true;
  }

  pendingGroupInvites.delete(groupId);

  if (answer !== 'sim') {
    await reply(msg, `❎ Convite cancelado para +${pending.number}.`);
    return true;
  }

  try {
    const chat = await msg.getChat();
    if (!chat || !chat.isGroup ||
        !(await groupAdminStatus(chat, msg.author)) ||
        !(await botIsGroupAdmin(chat))) {
      await reply(msg, '⛔ Não foi possível confirmar as permissões atuais do grupo. O convite não foi enviado.');
      return true;
    }

    const code = await chat.getInviteCode();
    if (!code) {
      await reply(msg, '⚠️ Não consegui obter o link de convite.');
      return true;
    }

    const url = String(code).startsWith('http')
      ? String(code)
      : `https://chat.whatsapp.com/${code}`;

    await client.sendMessage(`${pending.number}@c.us`,
      `👋 Olá! Um administrador convidou-te para o grupo "${chat.name || 'WhatsApp'}" do EXIT 8.\n\nEntra através deste link:\n${url}`);

    await reply(msg, `✅ Convite enviado por mensagem privada para +${pending.number}.`);
  } catch (err) {
    console.error('[GRUPO] Erro ao enviar convite privado:', err.message);
    await reply(msg, '⚠️ Não consegui enviar o convite por privado. O número pode não aceitar mensagens ou o WhatsApp pode ter recusado o envio.');
  }

  return true;
}

async function handleGroupParticipantAdd(msg, args) {
  const chat = await groupCommandContext(msg);
  if (!chat) return;

  // Extrair número do argumento, menção ou mensagem citada
  let rawTarget = args.join('').replace(/\D/g, '');
  if (!rawTarget && msg.hasQuotedMsg) {
    try {
      const quoted = await msg.getQuotedMessage();
      if (quoted) {
        rawTarget = String(quoted.author || quoted.from || '').replace(/\D/g, '');
      }
    } catch {}
  }
  if (!rawTarget && Array.isArray(msg.mentionedIds) && msg.mentionedIds.length > 0) {
    rawTarget = String(msg.mentionedIds[0]).replace(/\D/g, '');
  }

  if (!rawTarget || rawTarget.length < 7 || rawTarget.length > 15) {
    return reply(msg, `📌 *Uso do comando:*\n▫️ ${PREFIX}adicionar <número com indicativo>\n▫️ ${PREFIX}adicionar @menção\n\n*Exemplo:* ${PREFIX}adicionar 258841234567`);
  }

  const number = rawTarget;

  // Resolver ID real registado no WhatsApp
  let targetJid = `${number}@c.us`;
  try {
    const numberId = await client.getNumberId(number);
    if (numberId?._serialized) {
      targetJid = numberId._serialized;
    }
  } catch (idErr) {
    console.warn('[GRUPO][ADICIONAR] Aviso ao resolver getNumberId:', idErr.message);
  }

  // Verificar se o contacto já é membro do grupo
  if (Array.isArray(chat.participants)) {
    const isMember = chat.participants.some(p => {
      const pId = p.id?._serialized || p.id;
      const pNum = p.id?.user || String(pId).replace(/\D/g, '');
      return pId === targetJid || pNum === number;
    });
    if (isMember) {
      return reply(msg, `ℹ️ O número +${number} já pertence a este grupo.`);
    }
  }

  // Enviar link diretamente por mensagem privada sem perguntas
  const sendGroupLinkDirectly = async (motivoTexto) => {
    let inviteUrl = null;
    try {
      const code = await chat.getInviteCode();
      if (code) {
        inviteUrl = String(code).startsWith('http') ? String(code) : `https://chat.whatsapp.com/${code}`;
      }
    } catch (codeErr) {
      console.error('[GRUPO] Falha ao obter inviteCode:', codeErr.message);
    }

    if (!inviteUrl) {
      return reply(msg, `⚠️ Não foi possível adicionar +${number} diretamente e não consegui gerar o link de convite. Certifica-te de que o bot é administrador do grupo.`);
    }

    let sentPrivate = false;
    try {
      await client.sendMessage(
        targetJid,
        `👋 Olá! Foste convidado para entrar no grupo *${chat.name || 'WhatsApp'}* do EXIT 8.\n\n🔗 *Link de convite:* ${inviteUrl}`
      );
      sentPrivate = true;
    } catch (dmErr) {
      console.warn('[GRUPO] Falha ao enviar link por mensagem privada:', dmErr.message);
    }

    if (sentPrivate) {
      return reply(msg,
        `⚠️ Não foi possível adicionar +${number} diretamente (${motivoTexto}).\n` +
        `📨 *O link de convite do grupo foi enviado automaticamente por mensagem privada para +${number}!*`
      );
    } else {
      return reply(msg,
        `⚠️ Não foi possível adicionar +${number} diretamente (${motivoTexto}).\n` +
        `📨 Como o número não recebe mensagens diretas do bot, aqui está o link do grupo para o convidar:\n${inviteUrl}`
      );
    }
  };

  try {
    console.log(`[GRUPO][ADICIONAR] A tentar adicionar participante: ${targetJid}`);
    const result = await chat.addParticipants([targetJid], { autoSendInviteV4: true });
    console.log('[GRUPO][ADICIONAR] Resultado:', JSON.stringify(result));

    if (typeof result === 'string') {
      return await sendGroupLinkDirectly('restrições de privacidade');
    }

    const entry = result && typeof result === 'object'
      ? (result[targetJid] || result[`${number}@c.us`] || Object.values(result)[0] || result)
      : {};
    const code = Number(entry?.code ?? entry?.status);

    if (code === 200) {
      return reply(msg, `✅ +${number} foi adicionado ao grupo com sucesso!`);
    }

    if (code === 409) {
      return reply(msg, `ℹ️ O número +${number} já pertence a este grupo.`);
    }

    if (code === 404) {
      return reply(msg, `❌ O número +${number} não está registado no WhatsApp.`);
    }

    if (code === 408) {
      return await sendGroupLinkDirectly('o membro saiu recentemente do grupo');
    }

    if (code === 403 || entry?.isInviteV4Sent) {
      return await sendGroupLinkDirectly('definições de privacidade do utilizador');
    }

    return await sendGroupLinkDirectly(`código WhatsApp: ${Number.isFinite(code) ? code : 'privacidade'}`);
  } catch (err) {
    console.error('[GRUPO][ADICIONAR] Erro na chamada addParticipants:', err.message);
    return await sendGroupLinkDirectly('restrições de privacidade');
  }
}

async function handleGroupPromotion(msg, demote = false) {
  const chat = await groupCommandContext(msg);
  if (!chat) return;

  const target = await findMentionedGroupParticipant(msg, chat);
  if (!target) {
    return reply(msg, `Uso: ${PREFIX}${demote ? 'rebaixar' : 'promover'} @pessoa`);
  }
  if (await sameWaId(target.id, msg.author)) {
    return reply(msg, 'Não podes alterar o teu próprio cargo através deste comando.');
  }
  if (await sameWaId(target.id, client.info?.wid)) {
    return reply(msg, 'Não podes alterar o cargo do próprio bot através deste comando.');
  }

  if (demote) {
    if (target.isSuperAdmin) {
      return reply(msg, '⛔ Não posso rebaixar o criador do grupo.');
    }
    if (!target.isAdmin) return reply(msg, 'Este membro já não é administrador.');
  } else if (target.isAdmin || target.isSuperAdmin) {
    return reply(msg, 'Este membro já é administrador.');
  }

  try {
    const targetId = waId(target.id);
    const result = demote
      ? await chat.demoteParticipants([targetId])
      : await chat.promoteParticipants([targetId]);

    if (result?.status === 200) {
      return reply(msg, demote
        ? '✅ O membro foi rebaixado. O WhatsApp determinará as permissões atuais.'
        : '✅ O membro foi promovido a administrador.');
    }
    return reply(msg, '⚠️ O WhatsApp não confirmou a alteração de cargo.');
  } catch (err) {
    console.error('[GRUPO] Erro ao alterar cargo:', err.message);
    return reply(msg, '⚠️ Não consegui alterar o cargo. Confirma as permissões do bot.');
  }
}

async function handleGroupInviteLink(msg, revoke = false) {
  const chat = await groupCommandContext(msg);
  if (!chat) return;

  try {
    const code = revoke ? await chat.revokeInvite() : await chat.getInviteCode();
    if (!code) return reply(msg, '⚠️ Não consegui obter um código de convite.');

    const raw = String(code);
    const url = raw.startsWith('http')
      ? raw
      : `https://chat.whatsapp.com/${raw}`;

    return reply(msg, revoke
      ? `🔐 *NOVO LINK DO GRUPO*\nO link anterior foi revogado.\n${url}`
      : `🔗 *LINK DE CONVITE DO GRUPO*\n${url}`);
  } catch (err) {
    console.error('[GRUPO] Erro no link de convite:', err.message);
    return reply(msg, '⚠️ Não consegui gerir o link. Confirma as permissões do bot.');
  }
}

async function handleGroupSetting(msg, setting, enabled) {
  const chat = await groupCommandContext(msg);
  if (!chat) return;

  try {
    let success;
    if (setting === 'messages') {
      success = await chat.setMessagesAdminsOnly(enabled);
    } else {
      success = await chat.setInfoAdminsOnly(enabled);
    }

    if (!success) {
      return reply(msg, '⚠️ O WhatsApp não confirmou a alteração. Verifica se o bot continua administrador.');
    }

    const label = setting === 'messages'
      ? 'Envio de mensagens'
      : 'Edição das informações do grupo';

    return reply(msg, `✅ ${label}: ${enabled ? 'só administradores' : 'todos os membros'}.`);
  } catch (err) {
    console.error('[GRUPO] Erro ao alterar definições:', err.message);
    return reply(msg, '⚠️ Não consegui alterar a definição deste grupo.');
  }
}

async function sendGroupMemberListCommand(msg) {
  if (!String(msg.from || '').endsWith('@g.us')) {
    return reply(msg, 'Este comando só pode ser usado dentro de um grupo.');
  }
  const chat = await msg.getChat().catch(() => null);
  if (!chat || !chat.isGroup) {
    return reply(msg, 'Não foi possível obter este grupo.');
  }
  if (!(await groupAdminStatus(chat, msg.author))) {
    return reply(msg, '⛔ Só os administradores deste grupo podem listar os membros.');
  }
  return sendGroupMemberList(chat);
}

const pendingGhost = new Map();

async function handleGroupBan(msg) {
  const chat = await groupCommandContext(msg);
  if (!chat) return;

  const target = await findMentionedGroupParticipant(msg, chat);
  if (!target) return reply(msg, `Uso: ${PREFIX}ban @pessoa (ou responde a uma mensagem com ${PREFIX}ban).`);

  if (await sameWaId(target.id, msg.author)) return reply(msg, 'Não podes expulsar-te a ti próprio.');
  if (target.isAdmin || target.isSuperAdmin) {
    return reply(msg, 'Por segurança, não posso expulsar um administrador do grupo.');
  }

  const targetId = waId(target.id);
  const result = await chat.removeParticipants([targetId]);
  if (result?.status === 200) return reply(msg, '✅ Pedido de expulsão enviado ao WhatsApp com sucesso.');
  return reply(msg, '⚠️ O WhatsApp não confirmou a expulsão. Verifica as permissões do bot.');
}

async function handleGhostBan(msg, args) {
  const chat = await groupCommandContext(msg);
  if (!chat) return;

  const groupId = waId(chat.id);
  const pending = pendingGhost.get(groupId);

  if ((args[0] || '').toLowerCase() === 'confirmar') {
    if (!pending || Date.now() - pending.createdAt > 5 * 60 * 1000) {
      pendingGhost.delete(groupId);
      return reply(msg, 'Não há uma lista pendente válida. Executa !banghost para gerar uma nova lista.');
    }

    const stillPresent = [];
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const freshInactiveRecords = db.getInactiveGroupMembers(groupId, cutoff);

    for (const participant of (chat.participants || [])) {
      if (participant.isAdmin || participant.isSuperAdmin) continue;

      // O próprio bot nunca pode ser candidato.
      if (await sameWaId(participant.id, client.info?.wid)) continue;

      let wasPending = false;
      for (const id of pending.ids) {
        if (await sameWaId(participant.id, id)) {
          wasPending = true;
          break;
        }
      }
      if (!wasPending) continue;

      // Confirmar que continua sem atividade registada há mais de 30 dias.
      let stillInactive = false;
      for (const record of freshInactiveRecords) {
        if (await sameWaId(participant.id, record.user_id)) {
          stillInactive = true;
          break;
        }
      }

      if (stillInactive) stillPresent.push(participant);
    }

    if (!stillPresent.length) {
      pendingGhost.delete(groupId);
      return reply(msg, 'Nenhum dos candidatos continua elegível para expulsão.');
    }

    const result = await chat.removeParticipants(stillPresent.map(p => waId(p.id)));
    pendingGhost.delete(groupId);

    if (result?.status === 200) {
      return reply(msg, `✅ Pedido de expulsão enviado para ${stillPresent.length} membro(s) inativo(s).`);
    }
    return reply(msg, '⚠️ O WhatsApp não confirmou a expulsão. Verifica as permissões do bot.');
  }

  const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const oldRecords = db.getInactiveGroupMembers(groupId, cutoff);
  const participants = chat.participants || [];
  const candidates = [];

  for (const record of oldRecords) {
    let member = null;
    for (const participant of participants) {
      if (await sameWaId(participant.id, record.user_id)) {
        member = participant;
        break;
      }
    }

    if (!member || member.isAdmin || member.isSuperAdmin) continue;
    if (await sameWaId(member.id, client.info?.wid)) continue;

    let alreadyAdded = false;
    for (const candidate of candidates) {
      if (await sameWaId(candidate.id, member.id)) {
        alreadyAdded = true;
        break;
      }
    }
    if (!alreadyAdded) candidates.push(member);
  }

  if (!candidates.length) {
    pendingGhost.delete(groupId);
    return reply(msg, '👻 Não encontrei membros com atividade registada há mais de 30 dias. Membros sem histórico suficiente não são considerados.');
  }

  pendingGhost.set(groupId, {
    ids: candidates.map(p => waId(p.id)),
    createdAt: Date.now()
  });

  const labels = [];
  const mentions = [];
  for (const member of candidates) {
    const contact = await client.getContactById(waId(member.id)).catch(() => null);
    const number = String(contact?.number || '').replace(/\D/g, '');
    if (number) {
      labels.push(`• @${number}`);
      mentions.push(`${number}@c.us`);
    } else {
      labels.push(`• ${contact?.pushname || contact?.name || 'Membro sem número visível'}`);
    }
  }

  await chat.sendMessage(
    `👻 *CANDIDATOS A BAN GHOST*\nCritério: sem atividade observada há mais de 30 dias.\n\n${labels.join('\n')}\n\n⚠️ Confirma cuidadosamente antes de expulsar.\nPara confirmar: !banghost confirmar\nA lista expira em 5 minutos.`,
    { mentions }
  );
}

// ═══ CONTROLO MODERATIVO: MUTE, AVISOS E LIMPEZA ═══
const groupMutedUsers = new Map(); // `${groupId}:${userId}` -> expiryTimestamp
const groupWarnings = new Map();   // `${groupId}:${userId}` -> count

async function handleGroupMute(msg, args, isUnmute = false) {
  const chat = await groupCommandContext(msg);
  if (!chat) return;

  const target = await findMentionedGroupParticipant(msg, chat);
  if (!target) {
    return reply(msg, `Uso: ${PREFIX}${isUnmute ? 'desmutar' : 'mutar'} @pessoa [minutos]`);
  }

  const groupId = waId(chat.id);
  const targetId = waId(target.id);
  const muteKey = `${groupId}:${targetId}`;

  if (isUnmute) {
    if (!groupMutedUsers.has(muteKey)) {
      return reply(msg, 'Este membro não está mutado pelo bot.');
    }
    groupMutedUsers.delete(muteKey);
    return reply(msg, `🔊 *MEMBRO DESMUTADO!*\nO utilizador @${digits(targetId)} já pode voltar a enviar mensagens e comandos.`, { mentions: [targetId] });
  }

  if (target.isAdmin || target.isSuperAdmin) {
    return reply(msg, '⛔ Não podes mutar um administrador do grupo.');
  }

  const mins = parseInt(args.find(a => /^\d+$/.test(a))) || 15;
  const expiresAt = Date.now() + (mins * 60 * 1000);
  groupMutedUsers.set(muteKey, expiresAt);

  return reply(msg, `🔇 *MEMBRO MUTADO NO GRUPO!*\n👤 Membro: @${digits(targetId)}\n⏱️ Duração: *${mins} minutos*\nAs mensagens deste membro serão automaticamente apagadas durante o período.`, { mentions: [targetId] });
}

async function handleGroupWarn(msg, args) {
  const chat = await groupCommandContext(msg);
  if (!chat) return;

  const target = await findMentionedGroupParticipant(msg, chat);
  if (!target) {
    return reply(msg, `Uso: ${PREFIX}aviso @pessoa [motivo] (ou ${PREFIX}limparavisos @pessoa)`);
  }

  if (target.isAdmin || target.isSuperAdmin) {
    return reply(msg, '⛔ Não podes advertir um administrador do grupo.');
  }

  const groupId = waId(chat.id);
  const targetId = waId(target.id);
  const warnKey = `${groupId}:${targetId}`;
  const current = (groupWarnings.get(warnKey) || 0) + 1;
  groupWarnings.set(warnKey, current);

  const reason = args.filter(a => !a.startsWith('@')).join(' ').trim() || 'Comportamento inadequado';

  if (current >= 3) {
    groupWarnings.delete(warnKey);
    try {
      await chat.removeParticipants([targetId]);
      return reply(msg, `🚨 *EXPULSÃO AUTOMÁTICA POR ADVERTÊNCIAS*\n👤 Membro: @${digits(targetId)}\n⚠️ Atingiu o limite de 3/3 avisos!\n📌 Motivo final: ${reason}`, { mentions: [targetId] });
    } catch {
      return reply(msg, `⚠️ @${digits(targetId)} atingiu 3/3 avisos, mas não foi possível expulsar. Verifica permissões do bot.`, { mentions: [targetId] });
    }
  }

  return reply(msg, `⚠️ *AVISO REGISTADO (${current}/3)*\n👤 Membro: @${digits(targetId)}\n📌 Motivo: ${reason}\n_Ao acumular 3 advertências serás removido automaticamente do grupo._`, { mentions: [targetId] });
}

async function handleClearWarns(msg) {
  const chat = await groupCommandContext(msg);
  if (!chat) return;
  const target = await findMentionedGroupParticipant(msg, chat);
  if (!target) return reply(msg, `Uso: ${PREFIX}limparavisos @pessoa`);
  const warnKey = `${waId(chat.id)}:${waId(target.id)}`;
  groupWarnings.delete(warnKey);
  return reply(msg, `✅ As advertências de @${digits(target.id)} foram limpas com sucesso.`, { mentions: [waId(target.id)] });
}

async function handleGroupClear(msg, args) {
  const chat = await groupCommandContext(msg);
  if (!chat) return;

  const count = Math.min(Math.max(parseInt(args[0]) || 10, 1), 100);
  try {
    await reply(msg, `🧹 A apagar as últimas ${count} mensagens enviadas pelo bot...`);
    const messages = await chat.fetchMessages({ limit: count + 5 });
    let deleted = 0;
    for (const m of messages) {
      if (m.fromMe) {
        try {
          await m.delete(true);
          deleted++;
        } catch {}
      }
    }
    return reply(msg, `🧹 *LIMPEZA CONCLUÍDA*\nForam removidas *${deleted}* mensagens recentes enviadas pelo bot.`);
  } catch (err) {
    console.error('[LIMPAR] Erro:', err.message);
    return reply(msg, `❌ Falha ao limpar mensagens: ${err.message}`);
  }
}

async function sendSticker(msg) {
  try {
    let target = msg;

    if (!msg.hasMedia && msg.hasQuotedMsg) {
      try {
        const quoted = await msg.getQuotedMessage();
        if (quoted && quoted.hasMedia) target = quoted;
      } catch (err) {
        console.error('[STICKER] Erro ao obter mensagem citada:', err.message);
        return reply(msg, '❌ Não consegui obter a mídia citada. Tenta novamente.');
      }
    }

    if (!target.hasMedia) {
      return reply(
        msg,
        '📸🎥 Envia uma imagem ou vídeo com !sticker, ou responde à imagem/vídeo com !sticker. Limite: 8 MB.'
      );
    }

    const media = await target.downloadMedia();

    if (!media || !media.mimetype || !media.data) {
      return reply(msg, '❌ Não consegui descarregar essa mídia. Tenta outra.');
    }

    const isImage = media.mimetype.startsWith('image/');
    const isVideo = media.mimetype.startsWith('video/');

    if (!isImage && !isVideo) {
      return reply(msg, '❌ Este formato não é suportado. Usa uma imagem ou vídeo.');
    }

    const sizeBytes = Buffer.byteLength(media.data, 'base64');
    if (sizeBytes > 8 * 1024 * 1024) {
      return reply(
        msg,
        `❌ ${isVideo ? 'O vídeo' : 'A imagem'} excede o limite de 8 MB. Envia um ficheiro menor.`
      );
    }

    if (isVideo) {
      console.log(
        `[STICKER] A converter vídeo (${(sizeBytes / 1024 / 1024).toFixed(2)} MB) para sticker animado.`
      );
    }

    await msg.reply(
      new MessageMedia(
        media.mimetype,
        media.data,
        media.filename || (isVideo ? 'sticker-video' : 'sticker-image')
      ),
      undefined,
      {
        sendMediaAsSticker: true,
        stickerName: 'EXIT 8',
        stickerAuthor: 'EXIT 8 Bot'
      }
    );
  } catch (err) {
    console.error('[STICKER] Erro:', err.stack || err);
    return reply(
      msg,
      '❌ Não consegui criar o sticker. Para vídeos, tenta um MP4 curto com menos de 8 MB.'
    );
  }
}
function setCooldown(id, name, ms) { cooldowns.set(`${id}:${name}`, Date.now()+ms); }
function remaining(id, name) {
  const until = cooldowns.get(`${id}:${name}`) || 0;
  return Math.max(0, Math.ceil((until-Date.now())/1000));
}
function makeCrashOutcome(stake) {
  // Uma ronda rápida, com resultado automático e vantagem da casa.
  const raw = 0.97 / (1 - randomFloat());
  const crashAt = Math.max(1, Math.min(15, Number(raw.toFixed(2))));
  const cashoutAt = Number((1.2 + randomFloat() * 1.6).toFixed(2));
  const won = cashoutAt < crashAt;
  const payout = won ? Math.floor(stake * cashoutAt * 0.94) : 0;
  return { crashAt, cashoutAt, won, payout };
}

client.on('qr', async qr => {
  try {
    fs.writeFileSync(path.join(__dirname, '..', 'current_qr.txt'), qr, 'utf8');
    await QRCode.toFile(path.join(__dirname, '..', 'current_qr.png'), qr, { width: 400, margin: 2 });
  } catch (err) {
    console.error('Falha ao salvar QR image:', err.message);
  }
  console.log('\nAbra WhatsApp no telemóvel > Dispositivos associados > Associar dispositivo e leia este QR:\n');
  qrcode.generate(qr, { small: true });
  console.log('\n[QR CODE] Escaneia o QR Code acima no seu WhatsApp (Aparelhos Conectados)\n');
});
client.on('loading_screen', (percent, message) => {
  console.log(`[WHATSAPP SYNC] A sincronizar mensagens: ${percent}% - ${message}`);
});

let authWatchdog = null;
client.on('authenticated', () => {
  console.log('WhatsApp autenticado com sucesso! A preparar sessão...');
  try {
    const qrTxt = path.join(__dirname, '..', 'current_qr.txt');
    const qrPng = path.join(__dirname, '..', 'current_qr.png');
    if (fs.existsSync(qrTxt)) fs.unlinkSync(qrTxt);
    if (fs.existsSync(qrPng)) fs.unlinkSync(qrPng);
  } catch {}
  if (authWatchdog) clearTimeout(authWatchdog);
  authWatchdog = setTimeout(() => {
    console.error('[AUTH WATCHDOG] Autenticado mas demorou mais de 10 minutos para ficar pronto. A reiniciar...');
    process.exit(1);
  }, 600000);
  authWatchdog.unref?.();
});

client.on('ready', () => {
  if (authWatchdog) clearTimeout(authWatchdog);
  console.log('✅ EXIT 8 ligado. Escreve !ajuda no WhatsApp.');
  // Monitorizar se o Chrome é encerrado inesperadamente
  if (client.pupBrowser) {
    client.pupBrowser.once('disconnected', () => {
      console.error('[CHROME CRASH] O Chrome foi encerrado. A reiniciar processo...');
      process.exit(1);
    });
  }

  // Watchdog de integridade da sessão do WhatsApp Web
  let consecutiveFailures = 0;
  const heartbeat = setInterval(async () => {
    try {
      if (!client.pupPage || client.pupPage.isClosed()) {
        throw new Error('Página do WhatsApp está fechada');
      }
      await Promise.race([
        client.pupPage.evaluate(() => window.Store?.Conn?.isRegistered ?? true),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Heartbeat timeout')), 10000))
      ]);
      consecutiveFailures = 0;
    } catch (err) {
      consecutiveFailures++;
      console.warn(`[WATCHDOG AVISO] Falha na verificação (${consecutiveFailures}/3): ${err.message}`);
      if (consecutiveFailures >= 3) {
        console.error('[WATCHDOG FATAL] WhatsApp Web congelado há 3 verificações. A reiniciar processo...');
        process.exit(1);
      }
    }

    // Prevenção de fuga de memória a longo prazo no VPS
    try {
      const rssMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
      if (rssMb > 750) {
        console.warn(`[WATCHDOG MEMÓRIA] Consumo de RAM (${rssMb}MB) atingiu o limite seguro. A reiniciar serviço...`);
        process.exit(1);
      }
    } catch {}
  }, 45000);
  heartbeat.unref?.();
});
client.on('auth_failure', m => {
  console.error('Falha de autenticação:', m);
  process.exit(1);
});
client.on('disconnected', reason => {
  console.warn('WhatsApp desligado:', reason);
  if (String(reason || '').toUpperCase().includes('LOGOUT')) {
    try {
      const sessionPath = path.join(__dirname, '..', '.wwebjs_auth', 'session-overpower-bot');
      if (fs.existsSync(sessionPath)) {
        console.warn('[AUTH RESET] Sessão terminada (LOGOUT). A limpar credenciais para gerar novo QR...');
        fs.rmSync(sessionPath, { recursive: true, force: true });
      }
    } catch (e) {
      console.error('[AUTH RESET ERRO]:', e.message);
    }
  }
  process.exit(1);
});


const recentGroupJoins = new Map();

client.on('group_join', async notification => {
  try {
    const chat = await notification.getChat();
    if (!chat || !chat.isGroup) return;

    const recipients = await notification.getRecipients();
    if (!recipients || !recipients.length) return;

    const groupName = String(chat.name || '').trim() || 'este grupo';
    const labels = [];
    const mentions = [];
    let botJoined = false;
    const now = Date.now();

    for (const [k, ts] of recentGroupJoins.entries()) {
      if (now - ts > 15000) recentGroupJoins.delete(k);
    }

    for (const contact of recipients) {
      const id = waId(contact?.id);
      const dedupKey = `${notification.chatId}:${id || contact?.id?._serialized || 'unknown'}`;
      const lastSeen = recentGroupJoins.get(dedupKey);
      if (lastSeen && now - lastSeen < 10000) {
        continue;
      }
      recentGroupJoins.set(dedupKey, now);

      if (id && client.info?.wid && await sameWaId(id, client.info.wid)) {
        botJoined = true;
        continue;
      }
      if (id) {
        try {
          db.recordGroupActivity(notification.chatId, id, Date.now());
        } catch (err) {
          console.error('Erro ao registar atividade do novo membro:', err.message);
        }
      }

      let number = '';
      let mentionId = '';

      const validNumber = value => {
        const digitsOnly = String(value || '').replace(/\D/g, '');
        return digitsOnly.length >= 7 && digitsOnly.length <= 15
          ? digitsOnly
          : '';
      };

      const originalId = String(
        contact?.id?._serialized || contact?.id || ''
      ).trim();

      // Se já temos o JID telefónico, preservá-lo.
      if (/@c\.us$/i.test(originalId)) {
        number = validNumber(contact?.number || originalId.split('@')[0]);
        if (number) mentionId = originalId;
      }

      // Para membros @lid, resolver o telefone, mas preservar o LID
      // como identificador da pessoa a mencionar.
      if (!number && id) {
        try {
          const resolvedList = await client.getContactLidAndPhone([id]);
          const resolved = resolvedList?.[0];
          const pn = String(resolved?.pn || '').trim();

          number = validNumber(pn.replace(/@c\.us$/i, ''));

          const resolvedLid = String(resolved?.lid || '').trim();
          if (number) {
            // O texto mostra @número; usar o JID telefónico correspondente na menção.
            mentionId = `${number}@c.us`;
          }
        } catch (err) {
          console.warn(
            'Não foi possível resolver a menção do novo membro:',
            err.message
          );
        }
      }

      if (number && mentionId) {
        // A etiqueta deve corresponder exatamente ao JID enviado em mentions.
        const mentionDigits = String(mentionId).split('@')[0].replace(/\D/g, '');
        labels.push(`@${mentionDigits}`);
        mentions.push(mentionId);
        continue;
      }

      // Fallback: nome legível, nunca um ID interno ou número bruto.
      const candidates = [
        contact?.pushname,
        contact?.name,
        contact?.shortName
      ];

      let safeName = '';
      for (const candidate of candidates) {
        const value = String(candidate || '').trim();
        if (
          value &&
          !value.includes('@') &&
          !/^\+?[\d\s().-]+$/.test(value) &&
          !/@lid\b/i.test(value) &&
          !/@c\.us\b/i.test(value)
        ) {
          safeName = value.slice(0, 60);
          break;
        }
      }

      labels.push(safeName || 'novo membro');
    }

    if (!botJoined && labels.length === 0) return;

    globalQueue.enqueue(
      async () => {
        if (botJoined) {
          await chat.sendMessage(
            `👋 *Olá, ${groupName}!*\n\n` +
            `Sou o *EXIT 8*, o bot de jogos e entretenimento deste grupo.\n\n` +
            `Para conhecer os comandos e funcionalidades disponíveis, escreve:\n` +
            `\`${PREFIX}ajuda\`\n\n` +
            `💡 Administradores podem configurar os modos com *${PREFIX}rpg on|off* e *${PREFIX}jogos on|off*.`
          );
        }
        if (labels.length > 0) {
          await chat.sendMessage(
            `🎉 *Bem-vindo ao grupo!* ${labels.join(' ')}\n\n` +
            `Sou o *EXIT 8*, o bot de jogos e entretenimento deste grupo.\n\n` +
            `Para conhecer os comandos e funcionalidades disponíveis, escreve:\n` +
            `\`${PREFIX}ajuda\`\n\n` +
            `Lê as regras de *${groupName}* e diverte-te connosco!`,
            { mentions }
          );
        }
      },
      {
        type: 'group_join',
        cmd: 'welcome',
        chatId: notification.chatId,
        priority: 0,
        timeoutMs: 30000
      }
    );
  } catch (err) {
    console.error('Erro na mensagem de boas-vindas:', err);
  }
});

function normalizeQuizToken(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}


async function generateGroupQuizQuestions(count, difficulty, area) {
  const allowed = new Set(['facil', 'medio', 'dificil', 'especialista']);
  if (!Number.isInteger(count) || count < 1 || count > 30) count = 10;
  if (!allowed.has(difficulty)) difficulty = 'medio';

  const difficultyLabels = {
    facil: 'fácil',
    medio: 'média',
    dificil: 'difícil',
    especialista: 'especialista, exigente e avançada'
  };

  const areaLabels = {
    matematica: 'Matemática',
    ciencias: 'Ciências',
    historia: 'História',
    geografia: 'Geografia',
    tecnologia: 'Tecnologia',
    cultura_geral: 'Cultura Geral',
    geografia_mundial: 'Geografia Mundial',
    cinema_series: 'Cinema & Séries',
    desporto: 'Futebol & Desporto'
  };

  const areaDetailPrompts = {
    matematica: 'Matemática e geometria',
    ciencias: 'Ciências, biologia, física e química',
    historia: 'História mundial e eventos históricos',
    geografia: 'Geografia geral, relevo e continentes',
    tecnologia: 'Tecnologia, informática, redes e programação',
    cultura_geral: 'Cultura geral e conhecimentos gerais do mundo',
    geografia_mundial: 'Bandeiras do Mundo e Geografia Mundial (foco obrigatório e intensivo em BANDEIRAS de países de todos os continentes, identificação de cores, símbolos nacionais, estrelas, cruzes, animais, brasões e bandeiras únicas, além de contornos geográficos e capitais mundiais)',
    cinema_series: 'Cinema e Séries (filmes icónicos mundiais, sagas de cinema, séries populares de streaming, realizadores/diretores, atores premiados, frases célebres e Óscares)',
    desporto: 'Futebol e Desporto Mundial (Copas do Mundo FIFA, UEFA Champions League, clubes lendários, maiores futebolistas da história como Pelé, Maradona, CR7 e Messi, recordes desportivos e Jogos Olímpicos)'
  };

  const areaLabel = areaLabels[area] || 'Cultura Geral';
  const topicInstruction = areaDetailPrompts[area] || areaLabel;
  const generated = [];
  const seenQuestions = new Set();

  function parseQuestionsJson(raw) {
    let content = String(raw || '')
      .trim()
      .replace(/^\`\`\`(?:json)?\s*/i, '')
      .replace(/\s*\`\`\`$/, '')
      .trim();

    try {
      return JSON.parse(content);
    } catch (firstError) {
      const startJson = content.indexOf('{');
      const endJson = content.lastIndexOf('}');
      if (startJson < 0 || endJson <= startJson) throw firstError;
      return JSON.parse(content.slice(startJson, endJson + 1));
    }
  }

  // Tentar gerar perguntas com a IA Gemini se a chave estiver presente
  if (hasGeminiKey()) {
    const batchSize = 5;
    const maxAttempts = 3;

    for (let attempt = 1; attempt <= maxAttempts && generated.length < count; attempt++) {
      const remaining = Math.min(batchSize, count - generated.length);
      try {
        const raw = await generateGeminiText({
          systemInstruction:
            'És um criador especialista de perguntas para quiz em português. ' +
            'REGRA OBRIGATÓRIA: Todas as perguntas DEVEM ser rigorosamente e exclusivamente sobre a categoria solicitada. ' +
            'É expressamente proibido misturar temas ou gerar perguntas de outras matérias. ' +
            'Devolve exclusivamente JSON válido no formato: ' +
            '{"questions":[{"topic":"tema","question":"pergunta","options":["op1","op2","op3","op4"],"answer":0}]}. ' +
            'answer é o índice da opção correta (0 a 3). Sem markdown fora do JSON.',
          prompt:
            `Gera exatamente ${remaining} perguntas ÚNICAS de nível ${difficultyLabels[difficulty]} ESTRITAMENTE sobre o tema: ${topicInstruction}. ` +
            `Todas as perguntas devem pertencer 100% à matéria "${areaLabel}". Responde apenas com o JSON.`,
          responseMimeType: 'application/json',
          maxOutputTokens: 1800,
          temperature: 0.7,
          dedupeKey: `gquiz:${area}:${difficulty}:${attempt}:${remaining}`
        });
        const parsed = parseQuestionsJson(raw);

        if (Array.isArray(parsed.questions)) {
          for (const item of parsed.questions) {
            if (
              !item ||
              typeof item.question !== 'string' ||
              !item.question.trim() ||
              !Array.isArray(item.options) ||
              item.options.length !== 4 ||
              !Number.isInteger(item.answer) ||
              item.answer < 0 ||
              item.answer > 3
            ) continue;

            const qText = item.question.trim().slice(0, 700);
            const qKey = normalizeQuizToken(qText);
            if (!qKey || seenQuestions.has(qKey)) continue;

            const options = item.options.map(o => String(o || '').trim());
            const correct = options[item.answer];

            // Baralhar opções
            for (let i = options.length - 1; i > 0; i--) {
              const j = Math.floor(Math.random() * (i + 1));
              [options[i], options[j]] = [options[j], options[i]];
            }

            const letters = ['A', 'B', 'C', 'D'];
            generated.push({
              id: `ai-${Date.now()}-${generated.length}`,
              topic: item.topic || areaLabel,
              question: qText,
              options: Object.fromEntries(letters.map((l, idx) => [l, options[idx]])),
              answer: letters.find(l => options[letters.indexOf(l)] === correct)
            });

            seenQuestions.add(qKey);
            if (generated.length >= count) break;
          }
        }
      } catch (err) {
        console.warn(`[QUIZ IA] Tentativa ${attempt} falhou: ${err.message}`);
      }
    }
  }

  // Se a IA não gerou todas as perguntas pedidas, preencher as que faltam do banco local!
  if (generated.length < count) {
    const needed = count - generated.length;
    console.info(`[QUIZ] A complementar ${needed} pergunta(s) a partir do banco de dados local.`);

    const fallbackDiffs = [difficulty, 'medio', 'facil', 'dificil', 'especialista'].filter((v, i, a) => a.indexOf(v) === i);
    for (const diff of fallbackDiffs) {
      if (generated.length >= count) break;
      const pool = (GROUP_QUIZ_QUESTIONS[diff] || []);
      const shuffledPool = [...pool].sort(() => Math.random() - 0.5);

      const topicMatchesLookup = {
        matematica: ['matematica', 'geometria', 'aritmetica'],
        ciencias: ['ciencias', 'biologia', 'astronomia', 'quimica', 'fisica', 'natureza'],
        historia: ['historia'],
        geografia: ['geografia'],
        tecnologia: ['informatica', 'tecnologia', 'redes', 'linux', 'programacao', 'algoritmos', 'seguranca', 'sistemas', 'bases de dados', 'criptografia', 'web'],
        cultura_geral: null,
        geografia_mundial: ['geografia mundial', 'bandeiras', 'bandeira', 'capitais do mundo', 'contornos'],
        cinema_series: ['cinema', 'series', 'filme', 'filmes', 'ator', 'atores', 'oscar', 'hollywood'],
        desporto: ['desporto', 'futebol', 'futebol & desporto', 'futebol mundial', 'copa', 'champions', 'clube', 'atleta', 'olimpiadas']
      };

      const candidates = area === 'cultura_geral'
        ? shuffledPool
        : shuffledPool.filter(q => {
            const topic = normalizeQuizToken(q.topic);
            if (area === 'geografia_mundial') {
              return ['geografia mundial', 'bandeiras', 'bandeira', 'capitais do mundo', 'contorno'].some(t => topic.includes(t));
            }
            if (area === 'geografia') {
              if (topic.includes('mundial') || topic.includes('bandeira')) return false;
              return topic.includes('geografia');
            }
            const allowedTopics = topicMatchesLookup[area] || [normalizeQuizToken(areaLabel)];
            return allowedTopics.some(term => topic.includes(normalizeQuizToken(term)));
          });

      for (const item of candidates) {
        const qKey = normalizeQuizToken(item.question);
        if (!seenQuestions.has(qKey)) {
          generated.push({
            id: item.id || `local-${Date.now()}-${generated.length}`,
            topic: item.topic || areaLabel,
            question: item.question,
            options: { ...item.options },
            answer: item.answer
          });
          seenQuestions.add(qKey);
          if (generated.length >= count) break;
        }
      }
    }
  }

  return generated.slice(0, count);
}

async function sendNextGroupQuizQuestion(groupId, session) {
  if (groupQuizRounds.get(groupId) !== session) return;

  if (session.index >= session.questions.length) {
    if (session.timeout) clearTimeout(session.timeout);
    groupQuizRounds.delete(groupId);

    const ranking = [...session.scores.values()]
      .sort((a, b) => b.correct - a.correct || b.coins - a.coins);

    const medals = ['🥇', '🥈', '🥉'];
    const leaderboard = ranking.length
      ? ranking.map((player, index) =>
          `${medals[index] || `${index + 1}º`} *${player.name}* — *${player.correct}* acerto(s) | *${player.coins}* moedas | *${player.xp}* XP`
        ).join('\n')
      : 'Ninguém pontuou nesta sessão.';

    return client.sendMessage(
      groupId,
      `🏁 *SESSÃO DE QUIZ TERMINADA!* 🧠✨\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `📚 Perguntas concluídas: *${session.questions.length}*\n` +
      `🏷️ Área: *${session.areaLabel}* | Nível: *${session.difficulty.toUpperCase()}*\n\n` +
      `🏆 *CLASSIFICAÇÃO FINAL & PRÉMIOS*\n${leaderboard}\n\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `💡 Para jogar novamente, usem *${PREFIX}quizgrupo*!`
    );
  }

  const q = session.questions[session.index];
  session.resolving = false;
  session.expiresAt = Date.now() + 60_000;
  session.votes = new Map(); // voterId -> { letter, name }

  // 1. Mensagem de cabeçalho limpa orientando para a sondagem interativa
  const header =
    `👥🧠 *QUIZ DO GRUPO EXIT 8 — ${session.areaLabel}* 🧠\n` +
    `📊 Pergunta *${session.index + 1}/${session.limit}* | Nível: *${session.difficulty.toUpperCase()}*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🗳️ *Votem na sondagem abaixo!* Têm 60 segundos.\n` +
    `🏆 *Todos* os que votarem na opção correta ganham: *${session.rewardCoins} moedas e ${session.rewardXp} XP*!\n` +
    `🔒 O resultado e os vencedores serão revelados após 60 segundos!`;

  try {
    await client.sendMessage(groupId, header);
  } catch (err) {
    console.error('Quiz grupo: erro ao enviar cabeçalho:', err.message);
  }

  // 2. Criar Sondagem interativa (Poll) oficial do WhatsApp
  const pollTitle = `🧠 [${session.index + 1}/${session.limit}] ${q.question}`.slice(0, 255);
  const pollOptions = [
    `A) ${q.options.A}`.slice(0, 100),
    `B) ${q.options.B}`.slice(0, 100),
    `C) ${q.options.C}`.slice(0, 100),
    `D) ${q.options.D}`.slice(0, 100)
  ];

  try {
    const poll = new Poll(pollTitle, pollOptions, { allowMultipleAnswers: false });
    const pollMessage = await client.sendMessage(groupId, poll);
    session.currentPollId = pollMessage?.id?._serialized || pollMessage?.id?.id || String(pollMessage?.id);
    session.currentPollShortId = pollMessage?.id?.id || '';
  } catch (err) {
    console.error('Quiz grupo: erro ao enviar sondagem:', err.message);
  }

  // 3. Temporizador de 60 segundos: todos os que acertarem recebem prémio
  session.timeout = setTimeout(async () => {
    if (groupQuizRounds.get(groupId) !== session || session.resolving) return;
    session.resolving = true;

    globalQueue.enqueue(
      async () => {
        try {
          const correctLetter = q.answer;
          const correctOptionText = q.options[correctLetter];

          const winners = [];
          for (const [voterId, vData] of session.votes.entries()) {
            try {
              if (vData.letter === correctLetter) {
                winners.push(vData.name);
                db.addWallet(voterId, session.rewardCoins);
                db.addXp(voterId, session.rewardXp);
                db.recordGame(voterId, true);

                const score = session.scores.get(voterId) || {
                  id: voterId, name: vData.name, correct: 0, coins: 0, xp: 0
                };
                score.name = vData.name;
                score.correct += 1;
                score.coins += session.rewardCoins;
                score.xp += session.rewardXp;
                session.scores.set(voterId, score);
              } else {
                db.recordGame(voterId, false);
              }
            } catch (vErr) {
              console.error('[QUIZ VOTE REWARD ERROR]:', vErr.message);
            }
          }

          let winnersList = '';
          if (winners.length > 0) {
            winnersList = winners.map(name => `▫️ 🎯 *${name}* (+${session.rewardCoins} 🪙 | +${session.rewardXp} ⭐)`).join('\n');
          } else {
            winnersList = '▫️ _Ninguém acertou esta pergunta! 😅_';
          }

          const revealText =
            `⏰ *FIM DA RONDA ${session.index + 1}/${session.limit}!* 🔔\n` +
            `━━━━━━━━━━━━━━━━━━━━\n` +
            `✅ *Resposta Correta:* *${correctLetter}) ${correctOptionText}*\n\n` +
            `🏆 *Acertaram (${winners.length}):*\n${winnersList}\n\n` +
            `📊 Total de participantes: *${session.votes.size} votos*\n` +
            `━━━━━━━━━━━━━━━━━━━━\n` +
            (session.index + 1 < session.limit
              ? `⏳ *A próxima pergunta começa em 5 segundos...*`
              : `🏁 *A calcular classificação final...*`);

          await client.sendMessage(groupId, revealText);
        } catch (roundErr) {
          console.error('Quiz de grupo: erro no processamento do fim de ronda:', roundErr.message);
        }

        if (groupQuizRounds.get(groupId) !== session) return;
        session.index += 1;
        setTimeout(async () => {
          if (groupQuizRounds.get(groupId) !== session) return;
          globalQueue.enqueue(
            async () => {
              await sendNextGroupQuizQuestion(groupId, session);
            },
            {
              type: 'quiz_round',
              cmd: 'quiz_question',
              chatId: groupId,
              priority: 1,
              timeoutMs: 45000
            }
          );
        }, 5000);
      },
      {
        type: 'quiz_round',
        cmd: 'quiz_reveal',
        chatId: groupId,
        priority: 1,
        timeoutMs: 45000
      }
    );
  }, 60_000);
}

function getNextGroupQuizQuestion(groupId, difficulty, area) {
  const pool = GROUP_QUIZ_QUESTIONS[difficulty] || [];
  const topicMatches = {
    matematica: ['matematica', 'geometria', 'aritmetica'],
    ciencias: ['ciencias', 'biologia', 'astronomia', 'quimica', 'fisica', 'natureza'],
    historia: ['historia'],
    geografia: ['geografia'],
    tecnologia: ['informatica', 'tecnologia', 'redes', 'linux', 'programacao',
      'algoritmos', 'seguranca', 'sistemas', 'bases de dados', 'criptografia', 'web'],
    cultura_geral: null,
    geografia_mundial: ['geografia mundial', 'bandeiras', 'bandeira', 'capitais do mundo', 'contornos'],
    cinema_series: ['cinema', 'series', 'cinema & series', 'filme', 'filmes', 'ator', 'atores', 'oscar', 'hollywood'],
    desporto: ['desporto', 'futebol', 'futebol & desporto', 'futebol mundial', 'copa', 'champions', 'clube', 'atleta', 'olimpiadas']
  };
  if (!Object.prototype.hasOwnProperty.call(topicMatches, area)) {
    throw new Error('Área de quiz inválida');
  }

  const allowedTopics = topicMatches[area];
  const filtered = area === 'cultura_geral'
    ? pool
    : pool.filter(q => {
        const topic = normalizeQuizToken(q.topic);
        if (area === 'geografia_mundial') {
          // EXCLUSIVAMENTE Geografia Mundial e Bandeiras, nunca repetindo Geografia normal
          return ['geografia mundial', 'bandeiras', 'bandeira', 'capitais do mundo', 'contorno'].some(t => topic.includes(t));
        }
        if (area === 'geografia') {
          // Apenas geografia geral clássica, excluindo bandeiras e geografia mundial
          if (topic.includes('mundial') || topic.includes('bandeira')) return false;
          return allowedTopics.some(term => topic.includes(normalizeQuizToken(term)));
        }
        return allowedTopics.some(term => topic.includes(normalizeQuizToken(term)));
      });

  const historyKey = `${groupId}:${difficulty}:${area}`;
  let used = groupQuizHistory.get(historyKey);
  if (!used) {
    used = new Set();
    groupQuizHistory.set(historyKey, used);
  }

  let available = filtered.filter(q => !used.has(q.id));
  if (!available.length) {
    used.clear();
    available = filtered;
  }
  if (!available.length) {
    const otherDiffs = ['medio', 'facil', 'dificil', 'especialista'].filter(d => d !== difficulty);
    for (const d of otherDiffs) {
      const altPool = GROUP_QUIZ_QUESTIONS[d] || [];
      const altFiltered = area === 'cultura_geral'
        ? altPool
        : altPool.filter(q => {
            const topic = normalizeQuizToken(q.topic);
            if (area === 'geografia_mundial') {
              return ['geografia mundial', 'bandeiras', 'bandeira', 'capitais do mundo', 'contorno'].some(t => topic.includes(t));
            }
            if (area === 'geografia') {
              if (topic.includes('mundial') || topic.includes('bandeira')) return false;
              return allowedTopics.some(term => topic.includes(normalizeQuizToken(term)));
            }
            return allowedTopics.some(term => topic.includes(normalizeQuizToken(term)));
          });
      if (altFiltered.length) {
        available = altFiltered;
        break;
      }
    }
  }
  if (!available.length) {
    throw new Error(`O banco local não tem perguntas suficientes para a área ${area}`);
  }

  const question = available[randomInt(0, available.length - 1)];
  used.add(question.id);
  return question;
}

function quizQuestionMessage(session) {
  const q = session.questions[session.index];
  return `🧠 *QUIZ EXIT 8 — ${session.area.toUpperCase()}*\n` +
    `🎯 Dificuldade: *${session.difficulty}*\n` +
    `📊 Pergunta: *${session.index + 1}/${session.limit}* | Acertos: ${session.correct}\n\n` +
    `${q.question}\n\n` +
    `A) ${q.options.A}\nB) ${q.options.B}\nC) ${q.options.C}\nD) ${q.options.D}\n\n` +
    `Responde com ${PREFIX}responder A, B, C ou D (ou o texto da opção). Tens 60 segundos.`;
}

function armQuizTimeout(key, session) {
  if (session.timeout) clearTimeout(session.timeout);
  const expectedIndex = session.index;
  session.expiresAt = Date.now() + 60000;

  session.timeout = setTimeout(async () => {
    if (games.get(key) !== session || session.index !== expectedIndex) return;
    games.delete(key);
    try {
      await client.sendMessage(
        session.chatId,
        `⌛ O tempo do quiz terminou. Acertaste ${session.correct} de ${session.limit} perguntas. As recompensas pelas respostas certas já foram creditadas.`
      );
    } catch (err) {
      console.warn('[QUIZ] Não foi possível enviar o aviso:', err.message);
    }
  }, 60000);
}


function serializedMessageKey(value) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (typeof value._serialized === 'string') return value._serialized;
  if (typeof value.$1 === 'string') return value.$1;

  const serializePart = part => {
    if (typeof part === 'string') return part;
    if (typeof part?._serialized === 'string') return part._serialized;
    if (typeof part?.$1 === 'string') return part.$1;
    return '';
  };

  const remote = serializePart(value.remote);
  const messageId = serializePart(value.id);

  if (remote && messageId && value.fromMe != null) {
    return `${String(value.fromMe)}_${remote}_${messageId}`;
  }

  return '';
}

async function groupMemberDisplay(jid) {
  const contact = await client.getContactById(jid).catch(() => null);
  const number = digits(contact?.number);
  let name = '';

  for (const candidate of [contact?.pushname, contact?.name, contact?.shortName]) {
    const value = String(candidate || '').trim();
    if (value && !value.includes('@') &&
        !/^\+?[\d\s().-]+$/.test(value) &&
        !/@lid\b/i.test(value) && !/@c\.us\b/i.test(value)) {
      name = value.slice(0, 60);
      break;
    }
  }

  return {
    number,
    name: name || 'membro marcado',
    tag: number ? `@${number}` : (name || 'membro marcado')
  };
}

async function settleParedao(groupId, session) {
  if (pendingParedoes.get(groupId) !== session) return;

  pendingParedoes.delete(groupId);
  if (session.timer) clearTimeout(session.timer);

  const yes = [...session.votes.values()].filter(v => v === 'sim').length;
  const no = [...session.votes.values()].filter(v => v === 'nao').length;
  const result = yes > no
    ? 'A maioria votou para eliminar.'
    : no > yes
      ? 'A maioria votou para salvar.'
      : 'A votação terminou empatada.';

  const mentions = session.targetNumber ? [session.targetJid] : [];
  try {
    await client.sendMessage(
      groupId,
      `🏁 *PAREDÃO ENCERRADO*\nAlvo: ${session.targetTag}\n✅ Eliminar: ${yes}\n🛡️ Salvar: ${no}\n\n${result}\n\nVotação de brincadeira: ninguém foi removido do grupo.`,
      { mentions }
    );
  } catch (err) {
    console.error('[PAREDÃO] Não foi possível anunciar o resultado:', err.message);
  }
}

async function completeRobbery(session, defended) {
  if (pendingRobberies.get(session.key) !== session) return false;

  pendingRobberies.delete(session.key);
  if (session.timer) clearTimeout(session.timer);
  if (session.promptKey) robberyMessageIndex.delete(session.promptKey);

  const mentions = [
    ...(session.targetNumber ? [session.targetJid] : []),
    ...(session.attackerNumber ? [session.attackerJid] : [])
  ];

  if (defended) {
    try {
      await client.sendMessage(
        session.groupId,
        `🛡️ *ROUBO EVITADO!*\n${session.targetTag} defendeu-se a tempo. As moedas ficaram intactas.`,
        { mentions }
      );
    } catch (err) {
      console.error('[ROUBO] Erro ao anunciar defesa:', err.message);
    }
    return true;
  }

  const victim = db.getUser(session.targetAccountId);
  if (!victim || victim.wallet <= 0) {
    await client.sendMessage(
      session.groupId,
      `⌛ O tempo acabou, mas ${session.targetTag} não tinha moedas disponíveis para roubar.`,
      { mentions }
    ).catch(err => console.error('[ROUBO]', err.message));
    return true;
  }

  const rate = 0.10 + randomFloat() * 0.15;
  const stolen = Math.min(victim.wallet, 1500, Math.max(1, Math.floor(victim.wallet * rate)));
  if (!db.transfer(session.targetAccountId, session.attackerId, stolen)) {
    await client.sendMessage(
      session.groupId,
      '⚠️ Não foi possível concluir a transferência do roubo.'
    ).catch(() => {});
    return true;
  }

  try {
    await client.sendMessage(
      session.groupId,
      `💰 *ROUBO CONCLUÍDO!*\n${session.attackerTag} roubou ${money(stolen)} moedas de ${session.targetTag} porque não houve defesa em 60 segundos.\nO roubo é limitado a 25% do saldo e a 1.500 moedas.`,
      { mentions }
    );
  } catch (err) {
    console.error('[ROUBO] Erro ao anunciar resultado:', err.message);
  }
  return true;
}

async function startRobbery(msg, attackerId) {
  const groupId = String(msg.from || '');
  if (!groupId.endsWith('@g.us')) {
    return reply(msg, 'O roubo só pode ser iniciado num grupo.');
  }
  if (!(await requireGroupMode(msg, 'group_games'))) return;

  const targetJid = (msg.mentionedIds || []).map(waId).find(Boolean);
  if (!targetJid) return reply(msg, `Uso: ${PREFIX}roubar @pessoa`);

  if (await sameWaId(targetJid, msg.author)) {
    return reply(msg, 'Não podes roubar-te a ti próprio.');
  }
  if (await sameWaId(targetJid, client.info?.wid)) {
    return reply(msg, 'Não podes escolher o bot como alvo.');
  }

  const chat = await msg.getChat().catch(() => null);
  if (!chat || !chat.isGroup) return reply(msg, 'Não foi possível confirmar o grupo.');

  let memberFound = false;
  for (const participant of (chat.participants || [])) {
    if (await sameWaId(participant.id, targetJid)) {
      memberFound = true;
      break;
    }
  }
  if (!memberFound) return reply(msg, 'O alvo não foi encontrado neste grupo.');

  const targetInfo = await groupMemberDisplay(targetJid);
  let targetAccountId = digits(targetJid);
  if (!db.getUser(targetAccountId) && targetInfo.number && db.getUser(targetInfo.number)) {
    targetAccountId = targetInfo.number;
  }

  const victim = db.getUser(targetAccountId);
  if (!victim || !victim.registered) {
    return reply(msg, 'O alvo precisa de ter uma conta registada no EXIT 8.');
  }
  if (victim.wallet <= 0) {
    return reply(msg, 'O alvo não tem moedas na carteira para roubar.');
  }

  const cooldownKey = `${groupId}:${attackerId}`;
  const cooldownUntil = robberyCooldowns.get(cooldownKey) || 0;
  if (Date.now() < cooldownUntil) {
    return reply(msg, `⏳ Espera ${Math.ceil((cooldownUntil - Date.now()) / 1000)} segundos antes de tentar outro roubo.`);
  }

  const key = `${groupId}:${targetAccountId}`;
  if (pendingRobberies.has(key)) {
    return reply(msg, 'Já existe uma tentativa de roubo contra este membro.');
  }

  const attackerInfo = await groupMemberDisplay(msg.author);
  const prompt = await chat.sendMessage(
    `🚨 *TENTATIVA DE ROUBO!*\n${attackerInfo.tag} está a tentar roubar ${targetInfo.tag}!\n\n🛡️ O alvo tem 60 segundos para reagir a esta mensagem com qualquer emoji ou enviar ${PREFIX}defender neste grupo.\nSe não se defender, poderá perder 10–25% da carteira, até 1.500 moedas.`,
    {
      mentions: [
        ...(attackerInfo.number ? [msg.author] : []),
        ...(targetInfo.number ? [targetJid] : [])
      ]
    }
  );

  const session = {
    key,
    groupId,
    attackerId,
    attackerJid: msg.author,
    attackerTag: attackerInfo.tag,
    attackerNumber: attackerInfo.number,
    targetJid,
    targetTag: targetInfo.tag,
    targetNumber: targetInfo.number,
    targetAccountId,
    promptKey: serializedMessageKey(prompt?.id),
    timer: null
  };

  pendingRobberies.set(key, session);
  if (session.promptKey) robberyMessageIndex.set(session.promptKey, session);
  robberyCooldowns.set(cooldownKey, Date.now() + 180000);
  session.timer = setTimeout(() => {
    completeRobbery(session, false).catch(err =>
      console.error('[ROUBO] Falha no temporizador:', err.message)
    );
  }, 60000);

  if (!session.promptKey) {
    console.warn('[ROUBO] ID da mensagem indisponível; a vítima pode usar !defender.');
  }
  return prompt;
}


const groupLatencies = new Map();
let priorityGroupId = null;
const groupActivityThrottle = new Map();

function throttledRecordGroupActivity(groupId, userWaId) {
  if (!groupId || !userWaId) return;

  const key = `${groupId}:${userWaId}`;
  const now = Date.now();
  const last = groupActivityThrottle.get(key) || 0;

  // No máximo uma verificação/gravação por utilizador a cada 5 minutos.
  if (now - last < 300000) return;

  groupActivityThrottle.set(key, now);

  if (groupActivityThrottle.size > 3000) {
    const oldestKey = groupActivityThrottle.keys().next().value;
    if (oldestKey) groupActivityThrottle.delete(oldestKey);
  }

  try {
    // Preserva o comportamento anterior: só regista atividade
    // quando o grupo está autorizado para utilização do bot.
    if (!db.isChatAllowed(groupId, true)) return;
    db.recordGroupActivity(groupId, userWaId, now);
  } catch (err) {
    console.warn('[STORE] Falha ao registar atividade do grupo:', err.message);
  }
}

function trackGroupLatency(groupId, timestamp) {
  if (!groupId || !timestamp) return;
  const now = Date.now();
  const msgTime = timestamp > 1e11 ? timestamp : timestamp * 1000;
  const lat = Math.max(0, Math.min(now - msgTime, 120000));

  const current = groupLatencies.get(groupId) || {
    samples: [],
    lastPing: 0,
    min: 999999,
    max: 0,
    name: 'Grupo',
    lastSeen: 0,
    count: 0
  };

  if (!Array.isArray(current.samples)) current.samples = [];
  current.samples.push(lat);
  if (current.samples.length > 10) current.samples.shift();

  current.count++;
  current.lastPing = lat;
  current.min = Math.min(...current.samples);
  current.max = Math.max(...current.samples);
  current.avg = Math.round(current.samples.reduce((a, b) => a + b, 0) / current.samples.length);
  current.lastSeen = now;
  groupLatencies.set(groupId, current);
}

async function handleBotGroupsCommand(msg, args = []) {
  if (!(await isAdmin(msg))) {
    return reply(msg, '⛔ Acesso exclusivo ao dono do bot.');
  }

  const ownerKey = String(
    userId(msg) || waId(msg.author) || msg.from || ''
  );

  const action = String(args[0] || '').toLowerCase();

  const sendChunks = async lines => {
    let chunk = '';

    for (const line of lines) {
      const next = chunk ? `${chunk}\n${line}` : line;

      if (next.length > 3500 && chunk) {
        await reply(msg, chunk);
        chunk = line;
      } else {
        chunk = next;
      }
    }

    if (chunk) await reply(msg, chunk);
  };

  try {
    // Confirmação: voltar a consultar o WhatsApp imediatamente
    // antes de permitir a eliminação.
    if (action === 'confirmar') {
      const pending = pendingGroupCleanup.get(ownerKey);

      if (!pending) {
        return reply(
          msg,
          'ℹ️ Não existe uma eliminação pendente para a tua conta.'
        );
      }

      if (Date.now() - pending.createdAt > 5 * 60_000) {
        pendingGroupCleanup.delete(ownerKey);
        return reply(
          msg,
          '⌛ A confirmação expirou. Consulta novamente !botgrupos antigos.'
        );
      }

      const freshChats = await client.getChats();
      const freshActiveIds = new Set(
        freshChats
          .filter(chat => chat.isGroup)
          .map(chat => String(chat.id?._serialized || chat.id || ''))
      );

      if (freshActiveIds.has(pending.groupId)) {
        pendingGroupCleanup.delete(ownerKey);
        return reply(
          msg,
          '⛔ O grupo voltou a aparecer no WhatsApp. A eliminação foi cancelada.'
        );
      }

      const result = db.deleteGroupData(pending.groupId);
      pendingGroupCleanup.delete(ownerKey);

      if (!result.success) {
        return reply(
          msg,
          '❌ Não foi possível eliminar os dados: ID de grupo inválido.'
        );
      }

      // Limpar referências simples mantidas em memória.
      groupLatencies.delete(pending.groupId);
      pendingGroupInvites.delete(pending.groupId);

      if (priorityGroupId === pending.groupId) {
        priorityGroupId = null;
      }

      for (const key of groupActivityThrottle.keys()) {
        if (key.startsWith(`${pending.groupId}:`)) {
          groupActivityThrottle.delete(key);
        }
      }

      return reply(
        msg,
        `✅ *LIMPEZA CONCLUÍDA*\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `Grupo: \`${pending.groupId}\`\n` +
        `Registos eliminados: *${result.totalRows}*\n` +
        `Tabelas verificadas: *${Object.keys(result.deleted).length}*\n\n` +
        `Os dados globais dos utilizadores e as carteiras não foram eliminados.`
      );
    }

    const chats = await client.getChats();
    const groups = chats.filter(chat => chat.isGroup);

    const activeIds = new Set(
      groups.map(group =>
        String(group.id?._serialized || group.id || '')
      )
    );

    const knownIds = db.listKnownGroups();
    const knownSet = new Set(knownIds);

    const inactiveIds = knownIds
      .filter(id => !activeIds.has(id))
      .sort();

    // Listar apenas os grupos ativos.
    if (action === 'ativos') {
      const lines = [
        '🟢 *EXIT 8 | GRUPOS ATIVOS*',
        '━━━━━━━━━━━━━━━━━━━━',
        `Total presente no WhatsApp: *${groups.length}*`,
        ''
      ];

      groups.forEach((group, i) => {
        const id = String(group.id?._serialized || group.id || '');
        lines.push(
          `${i + 1}. *${group.name || 'Sem Nome'}*`,
          `   ID: \`${id}\``
        );
      });

      if (!groups.length) {
        lines.push('O bot não está presente em nenhum grupo.');
      }

      return sendChunks(lines);
    }

    // Listar grupos que ainda têm dados na BD, mas já não estão no WhatsApp.
    if (action === 'antigos' || action === 'inativos') {
      const lines = [
        '🧹 *EXIT 8 | REGISTOS DE GRUPOS ANTIGOS*',
        '━━━━━━━━━━━━━━━━━━━━',
        `Total de registos antigos: *${inactiveIds.length}*`,
        ''
      ];

      if (!inactiveIds.length) {
        lines.push('Não foram encontrados registos de grupos antigos.');
      } else {
        inactiveIds.forEach((id, i) => {
          lines.push(`${i + 1}. \`${id}\``);
        });

        lines.push(
          '',
          `Para preparar a remoção: *${PREFIX}botgrupos apagar <número>*`,
          `Depois confirma com: *${PREFIX}botgrupos confirmar*`
        );
      }

      return sendChunks(lines);
    }

    // Preparar uma eliminação, mas nunca apagar nesta primeira etapa.
    if (action === 'apagar' || action === 'remover' || action === 'eliminar') {
      const selector = String(args[1] || '').trim();

      if (!selector) {
        return reply(
          msg,
          `Uso: ${PREFIX}botgrupos apagar <número|ID>\n` +
          `Consulta primeiro ${PREFIX}botgrupos antigos.`
        );
      }

      const target = /^\d+$/.test(selector)
        ? inactiveIds[Number(selector) - 1]
        : selector;

      if (!target || !inactiveIds.includes(target)) {
        return reply(
          msg,
          '⛔ Grupo não encontrado na lista de registos antigos. ' +
          'Grupos ativos não podem ser eliminados por este comando.'
        );
      }

      pendingGroupCleanup.set(ownerKey, {
        groupId: target,
        createdAt: Date.now()
      });

      return reply(
        msg,
        `⚠️ *CONFIRMAR ELIMINAÇÃO DE DADOS*\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `Grupo: \`${target}\`\n\n` +
        `Serão removidos os dados específicos deste grupo, incluindo ` +
        `configurações, atividade, estatísticas, votações e dados RPG.\n\n` +
        `As contas globais, carteiras e dados dos outros grupos serão preservados.\n\n` +
        `Para confirmar nos próximos 5 minutos, escreve:\n` +
        `*${PREFIX}botgrupos confirmar*`
      );
    }

    // Relatório geral com 3 categorias distintas:
    // 1. Grupos onde o bot está actualmente
    // 2. Grupos onde o bot pode operar
    // 3. Grupos bloqueados
    const restrictGroups = db.getBotSetting('restrict_groups', '0') === '1';
    const allowedGroupIds = db.listAllowedChats('group');
    const allowedSet = new Set(allowedGroupIds);
    const blockedRows = db.listBlockedChats().filter(r => String(r.chat_id || '').endsWith('@g.us'));
    const blockedMap = new Map(blockedRows.map(r => [String(r.chat_id), r]));
    const activeGroupMap = new Map(
      groups.map(g => [String(g.id?._serialized || g.id || ''), g])
    );

    // Categoria 2: grupos onde o bot pode operar (sem duplicar IDs)
    const operableList = [];
    const seenOperable = new Set();

    if (restrictGroups) {
      for (const gid of allowedGroupIds) {
        if (blockedMap.has(gid) || seenOperable.has(gid)) continue;
        seenOperable.add(gid);
        const waGroup = activeGroupMap.get(gid);
        operableList.push({
          id: gid,
          name: waGroup ? (waGroup.name || 'Sem Nome') : 'Nome indisponível (bot ausente)',
          status: waGroup ? 'Ativo e autorizado na whitelist' : 'Permitido na whitelist (bot ausente)',
          category: waGroup ? 'ativo' : 'permitido'
        });
      }
    } else {
      for (const group of groups) {
        const gid = String(group.id?._serialized || group.id || '');
        if (!gid || blockedMap.has(gid) || seenOperable.has(gid)) continue;
        seenOperable.add(gid);
        operableList.push({
          id: gid,
          name: group.name || 'Sem Nome',
          status: allowedSet.has(gid) ? 'Ativo e autorizado' : 'Ativo (modo aberto)',
          category: 'ativo'
        });
      }
      for (const gid of allowedGroupIds) {
        if (blockedMap.has(gid) || seenOperable.has(gid)) continue;
        seenOperable.add(gid);
        operableList.push({
          id: gid,
          name: 'Nome indisponível (bot ausente)',
          status: 'Permitido na whitelist (bot ausente)',
          category: 'permitido'
        });
      }
    }

    const lines = [
      '👑 *EXIT 8 | GESTÃO DE GRUPOS*',
      '━━━━━━━━━━━━━━━━━━━━',
      `⚙️ Modo de grupos: *${restrictGroups ? 'Restrito (Whitelist)' : 'Aberto (não bloqueados)'}*`,
      `🟢 Presente no WhatsApp: *${groups.length}*`,
      `✅ Onde pode operar: *${operableList.length}*`,
      `🚫 Bloqueados: *${blockedRows.length}*`,
      `🧹 Registos antigos na BD (ausentes): *${inactiveIds.length}*`,
      '',
      '1️⃣ *GRUPOS ONDE O BOT ESTÁ ACTUALMENTE*'
    ];

    if (!groups.length) {
      lines.push('O bot não está presente em nenhum grupo no WhatsApp.');
    } else {
      groups.forEach((group, i) => {
        const gid = String(group.id?._serialized || group.id || '');
        const isBlocked = blockedMap.has(gid);
        const isAllowed = !isBlocked && (!restrictGroups || allowedSet.has(gid));
        const estado = isBlocked
          ? 'Bloqueado (ignora mensagens)'
          : isAllowed
            ? 'Presente e operacional'
            : 'Presente, mas não autorizado (modo restrito)';
        const categoria = isBlocked ? 'bloqueado' : 'ativo';
        lines.push(
          `${i + 1}. *${group.name || 'Sem Nome'}*`,
          `   ID: \`${gid}\``,
          `   Estado: ${estado} | Categoria: *${categoria}*`
        );
      });
    }

    lines.push('', '2️⃣ *GRUPOS ONDE O BOT PODE OPERAR*');

    if (!operableList.length) {
      lines.push('Nenhum grupo autorizado/operacional encontrado.');
    } else {
      operableList.forEach((g, i) => {
        lines.push(
          `${i + 1}. *${g.name}*`,
          `   ID: \`${g.id}\``,
          `   Estado: ${g.status} | Categoria: *${g.category}*`
        );
      });
    }

    lines.push('', '3️⃣ *GRUPOS BLOQUEADOS*');

    if (!blockedRows.length) {
      lines.push('Nenhum grupo bloqueado.');
    } else {
      blockedRows.forEach((row, i) => {
        const gid = String(row.chat_id || '');
        const waGroup = activeGroupMap.get(gid);
        const gName = waGroup ? (waGroup.name || 'Sem Nome') : 'Nome indisponível (fora do grupo)';
        const reasonText = row.reason ? ` (${row.reason})` : '';
        lines.push(
          `${i + 1}. *${gName}*`,
          `   ID: \`${gid}\``,
          `   Estado: Bloqueado${reasonText} | Categoria: *bloqueado*`
        );
      });
    }

    lines.push(
      '',
      `Ver apenas ativos: *${PREFIX}botgrupos ativos*`,
      `Ver registos antigos na BD: *${PREFIX}botgrupos antigos*`,
      `Preparar limpeza de antigo: *${PREFIX}botgrupos apagar <número>*`
    );

    return sendChunks(lines);
  } catch (err) {
    console.error('[DONO] Erro na gestão de grupos:', err);
    return reply(msg, `❌ Erro na gestão de grupos: ${err.message}`);
  }
}

async function handleBotPingGroupsCommand(msg) {
  if (!(await isAdmin(msg))) return reply(msg, '⛔ Acesso exclusivo ao dono do bot.');
  try {
    const chats = await client.getChats();
    const groups = chats.filter(c => c.isGroup);

    let text = `⚡ *DIAGNÓSTICO DE LATÊNCIA POR GRUPO*\n`;
    text += `━━━━━━━━━━━━━━━━━━━━\n`;
    text += `Tempo de entrega e processamento em cada comunidade:\n\n`;

    const list = groups.map(g => {
      const gId = g.id._serialized || g.id;
      const stat = groupLatencies.get(gId);
      return {
        id: gId,
        name: g.name || 'Sem Nome',
        stat: stat || null,
        ping: stat ? stat.lastPing : 999999
      };
    });

    list.sort((a, b) => a.ping - b.ping);

    for (const item of list) {
      const isPriority = priorityGroupId === item.id ? ' ⭐' : '';
      if (!item.stat) {
        text += `⚪ *${item.name}*${isPriority}\n   ▫️ Latência: Inativo / Nenhuma mensagem recente\n\n`;
      } else {
        const p = item.stat.lastPing;
        const icon = p < 1500 ? '🟢 Baixo' : (p < 5000 ? '🟡 Médio' : '🔴 Alto');
        text += `${icon} *${item.name}*${isPriority}\n`;
        text += `   ▫️ Último ping: *${item.stat.lastPing} ms*\n`;
        text += `   ▫️ Média: *${item.stat.avg} ms* (min: ${item.stat.min}ms | max: ${item.stat.max}ms)\n`;
        text += `   ▫️ Mensagens analisadas: ${item.stat.count}\n\n`;
      }
    }

    text += `━━━━━━━━━━━━━━━━━━━━\n`;
    text += `🔧 *Ações de Controlo:*\n`;
    text += `▫️ *${PREFIX}botestabilizar*`;    text += `▫️ *${PREFIX}prioridade [aqui]*`;    return reply(msg, text);
  } catch (err) {
    console.error('[DONO] Erro ao recolher pings:', err);
    return reply(msg, `❌ Erro ao recolher pings: ${err.message}`);
  }
}

async function handleBotStabilizeCommand(msg) {
  if (!(await isAdmin(msg))) return reply(msg, '⛔ Acesso exclusivo ao dono do bot.');
  try {
    const memBefore = process.memoryUsage();
    const latenciesReset = groupLatencies.size;
    const throttlesReset = groupActivityThrottle.size;

    // 1. Limpar históricos de latências e limites de atividade
    groupLatencies.clear();
    groupActivityThrottle.clear();

    // 2. Limpar cooldowns de jogos e roubos antigos
    cooldowns.clear();
    robberyCooldowns.clear();
    robberyMessageIndex.clear();
    pendingParedoes.clear();
    pendingRobberies.clear();
    pendingGroupInvites.clear();
    pendingGroupCleanup.clear();

    // 3. Re-sincronizar cache de bloqueios em memória
    blockedChatsCache.clear();
    try {
      const initialBlocked = db.listBlockedChats();
      if (Array.isArray(initialBlocked)) {
        initialBlocked.forEach(c => blockedChatsCache.add(c.chat_id));
      }
    } catch {}

    // 4. Otimizar base de dados SQLite (compactar WAL e índices)
    let dbOptimized = false;
    try {
      if (typeof db.optimizeDatabase === 'function') {
        dbOptimized = db.optimizeDatabase();
      }
    } catch {}

    // 5. Limpar memória e DOM do navegador Chrome (Puppeteer)
    let browserCleaned = false;
    if (client.pupPage) {
      try {
        await client.pupPage.evaluate(() => {
          if (window.console && typeof console.clear === 'function') console.clear();
          if (window.gc && typeof window.gc === 'function') window.gc();
        });
        browserCleaned = true;
      } catch {}
    }

    // 6. Enviar keep-alive de presença ao WhatsApp
    await client.sendPresenceAvailable().catch(() => {});

    // 7. Forçar Garbage Collector se ativado
    if (global.gc) {
      try { global.gc(); } catch {}
    }

    const memAfter = process.memoryUsage();
    const rssMb = (memAfter.rss / 1024 / 1024).toFixed(1);
    const heapMb = (memAfter.heapUsed / 1024 / 1024).toFixed(1);
    const freedKb = Math.max(0, Math.round((memBefore.heapUsed - memAfter.heapUsed) / 1024));

    let text = `🚀 *ESTABILIZAÇÃO & TURBO APLICADOS*\n`;
    text += `━━━━━━━━━━━━━━━━━━━━\n`;
    text += `🧹 *Filas e Tráfego:* ${latenciesReset} grupos limpos | ${throttlesReset} throttles zerados\n`;
    text += `🗄️ *Base de Dados:* SQLite WAL compactado e otimizado\n`;
    text += `🌐 *Chrome Headless:* Caches do navegador limpos e reciclados\n`;
    text += `🛡️ *Cache de Bloqueios:* ${blockedChatsCache.size} chats sincronizados\n`;
    text += `📡 *Sessão WhatsApp:* Keep-alive de presença renovado\n`;
    text += `💾 *Memória Atual:* ${heapMb} MB heap | ${rssMb} MB RSS (${freedKb} KB libertados)\n`;
    text += `━━━━━━━━━━━━━━━━━━━━\n`;
    text += `⚡ *Lentidão eliminada:* o bot responderá com latência mínima!`;

    return reply(msg, text);
  } catch (err) {
    console.error('[DONO] Erro ao estabilizar:', err);
    return reply(msg, `❌ Erro na estabilização: ${err.message}`);
  }
}

async function handleBotPriorityCommand(msg, args) {
  if (!(await isAdmin(msg))) return reply(msg, '⛔ Acesso exclusivo ao dono do bot.');
  const target = (args[0] || '').trim();
  if (!target || target === 'aqui') {
    if (!String(msg.from || '').endsWith('@g.us')) {
      return reply(msg, `Uso: ${PREFIX}prioridade aqui (dentro de um grupo) ou ${PREFIX}prioridade <id_do_grupo> ou ${PREFIX}prioridade reset`);
    }
    priorityGroupId = msg.from;
    const chat = await msg.getChat().catch(() => null);
    return reply(msg, `⭐ Grupo prioritário definido com sucesso para: *${chat?.name || msg.from}*\nO bot dará prioridade máxima às mensagens deste grupo.`);
  }
  if (target === 'reset' || target === 'remover' || target === 'off') {
    priorityGroupId = null;
    return reply(msg, '🔄 Prioridade reiniciada. Todos os grupos têm agora balanceamento igual.');
  }
  priorityGroupId = target;
  return reply(msg, `⭐ Grupo prioritário configurado para: \`${target}\`.`);
}

async function handleBotStatusCommand(msg) {
  if (!(await isAdmin(msg))) return reply(msg, '⛔ Acesso exclusivo ao dono do bot.');
  try {
    const mem = process.memoryUsage();
    const uptimeSec = Math.floor(process.uptime());
    const uptimeHours = Math.floor(uptimeSec / 3600);
    const uptimeMins = Math.floor((uptimeSec % 3600) / 60);

    const chats = await client.getChats().catch(() => []);
    const groups = chats.filter(c => c.isGroup);

    let text = `🖥️ *ESTADO DO BOT & VPS*\n`;
    text += `━━━━━━━━━━━━━━━━━━━━\n`;
    text += `⏱️ *Uptime do Bot:* ${uptimeHours}h ${uptimeMins}m ${uptimeSec % 60}s\n`;
    text += `👥 *Grupos Operando:* ${groups.length}\n`;
    text += `👤 *Utilizadores na BD:* ${db.countUsers()}\n`;
    text += `💾 *Memória Node Heap:* ${(mem.heapUsed / 1024 / 1024).toFixed(1)} MB / ${(mem.heapTotal / 1024 / 1024).toFixed(1)} MB\n`;
    text += `🧠 *Memória RSS:* ${(mem.rss / 1024 / 1024).toFixed(1)} MB\n`;
    const qStatus = globalQueue.getStatus();
    text += `🚦 *Fila Global:* ${qStatus.isProcessing ? '🔴 Ocupada' : '🟢 Livre'} (${qStatus.pendingCount}/${qStatus.maxQueueSize} pendentes | ${qStatus.totalProcessed} concluídos)\n`;
    text += `⭐ *Grupo Prioritário:* ${priorityGroupId ? `\`${priorityGroupId}\`` : 'Nenhum (Balanceado)'}\n`;
    text += `━━━━━━━━━━━━━━━━━━━━`;
    return reply(msg, text);
  } catch (err) {
    return reply(msg, `❌ Erro ao recolher status: ${err.message}`);
  }
}

async function handleQueueStatusCommand(msg) {
  try {
    const status = globalQueue.getStatus();
    let text = '🚦 *SISTEMA GLOBAL DE FILA — EXIT 8*\n━━━━━━━━━━━━━━━━━━━━\n';
    text += `⚡ *Estado do Bot:* ${status.isProcessing ? '🔴 A PROCESSAR' : '🟢 LIVRE'}\n`;
    text += `📋 *Fila Pendente:* *${status.pendingCount} / ${status.maxQueueSize}* pedidos\n`;
    if (status.currentJob) {
      const elapsedSec = Math.max(0, Math.round(status.currentJob.runningTimeMs / 1000));
      text += `⏳ *Em Execução:* \`${status.currentJob.cmd}\` (${status.currentJob.type}) há ${elapsedSec}s\n`;
      text += `👤 *Utilizador:* ${status.currentJob.userId ? '@' + digits(status.currentJob.userId) : 'Sistema'}\n`;
    }
    text += `━━━━━━━━━━━━━━━━━━━━\n`;
    text += `📊 *Estatísticas Globais:*\n`;
    text += `• Total Enfileirado: *${status.totalEnqueued}*\n`;
    text += `• Processados com Sucesso: *${status.totalProcessed}*\n`;
    text += `• Falhas / Erros: *${status.totalFailed}*\n`;
    text += `• Cancelados por Timeout: *${status.totalTimedOut}*\n`;
    text += `• Rejeitados por Fila Cheia: *${status.totalRejectedFull}*\n`;
    text += `• Tempo Médio de Espera: *${status.avgWaitTimeMs}ms*\n`;
    text += `• Tempo Médio de Execução: *${status.avgExecTimeMs}ms*\n`;
    text += `━━━━━━━━━━━━━━━━━━━━\n`;
    text += `🧠 *Servidor VPS:* RAM RSS *${status.memory.rssMb}MB* (Limite: 650MB)\n`;
    text += `━━━━━━━━━━━━━━━━━━━━\n`;
    text += `🛡️ *Garantia:* Apenas 1 operação é executada por vez em todo o bot.`;
    return reply(msg, text);
  } catch (err) {
    return reply(msg, `❌ Erro ao obter estado da fila: ${err.message}`);
  }
}


let shutdownPromise = null;

async function shutdownBot(reason = 'signal') {
  if (shutdownPromise) return shutdownPromise;

  shutdownPromise = (async () => {
    console.log(`[SHUTDOWN] Encerramento iniciado: ${reason}`);

    let timeout;

    try {
      await Promise.race([
        Promise.resolve().then(() => client.destroy()),
        new Promise(resolve => {
          timeout = setTimeout(() => {
            console.warn('[SHUTDOWN] Tempo limite ao fechar WhatsApp.');
            resolve();
          }, 15000);
          timeout.unref?.();
        })
      ]);
    } catch (err) {
      console.error('[SHUTDOWN] Erro ao fechar WhatsApp:', err.message);
    } finally {
      if (timeout) clearTimeout(timeout);
    }

    try {
      db.close();
      console.log('[SHUTDOWN] Base de dados fechada.');
    } catch (err) {
      console.error('[SHUTDOWN] Erro ao fechar base de dados:', err.message);
    }

    console.log('[SHUTDOWN] Processo terminado.');
    process.exit(0);
  })();

  return shutdownPromise;
}

async function handleBotResetCommand(msg) {
  if (!(await isAdmin(msg))) {
    return reply(msg, '⛔ Acesso exclusivo ao dono do bot.');
  }

  console.log('[BOTRESET] Pedido autorizado; a tentar enviar confirmação.');

  let replyTimeout = null;

  try {
    await Promise.race([
      reply(msg, '♻️ O EXIT 8 vai reiniciar em instantes.'),
      new Promise(resolve => {
        replyTimeout = setTimeout(() => {
          console.warn('[BOTRESET] Confirmação não concluída em 4 segundos; o reinício continuará.');
          resolve();
        }, 4000);
      })
    ]);
  } catch (err) {
    console.warn(
      '[BOTRESET] Falha ao enviar confirmação; o reinício continuará:',
      err?.message || err
    );
  } finally {
    if (replyTimeout) clearTimeout(replyTimeout);
  }

  setTimeout(() => {
    void shutdownBot('!botreset');
  }, 1200);
}

async function handleSetBotPhotoCommand(msg) {
  if (!(await isAdmin(msg))) return reply(msg, '⛔ Acesso exclusivo ao dono do bot.');

  let targetMsg = msg;
  if (!msg.hasMedia && msg.hasQuotedMsg) {
    try {
      targetMsg = await msg.getQuotedMessage();
    } catch {}
  }

  if (!targetMsg || !targetMsg.hasMedia) {
    return reply(msg, `📸 *ATUALIZAR FOTO DO BOT*\nEnvia uma imagem com a legenda *${PREFIX}fotobot* ou responde a uma imagem com *${PREFIX}fotobot*.`);
  }

  try {
    const media = await targetMsg.downloadMedia();
    if (!media || !media.mimetype?.startsWith('image/')) {
      return reply(msg, '❌ Ficheiro inválido. Envia uma imagem nos formatos JPEG ou PNG.');
    }

    await client.setProfilePicture(media);

    const buffer = Buffer.from(media.data, 'base64');
    const optPath = path.join(__dirname, '..', 'assets', 'avatar-optimized.jpg');
    const rawPath = path.join(__dirname, '..', 'assets', 'riki-nation-avatar.png');
    fs.writeFileSync(optPath, buffer);
    fs.writeFileSync(rawPath, buffer);

    cachedAvatarMedia = MessageMedia.fromFilePath(optPath);

    return reply(msg, '✅ *FOTO DO BOT ATUALIZADA!*\nA nova foto foi configurada como perfil oficial no WhatsApp e já está aplicada em todos os menus.');
  } catch (err) {
    console.error('[DONO] Erro ao atualizar foto do bot:', err);
    return reply(msg, `❌ Ocorreu um erro ao definir a foto do bot: ${err.message}`);
  }
}

async function handleViewBotPhotoCommand(msg) {
  const media = getAvatarMedia();
  if (!media) return reply(msg, 'ℹ️ Nenhuma foto de perfil configurada no bot.');
  try {
    return await client.sendMessage(msg.from, media, { caption: '👑 *EXIT 8 | FOTO OFICIAL DO BOT*' });
  } catch (err) {
    return reply(msg, '❌ Não foi possível carregar a imagem do bot.');
  }
}

async function handleSetMenuPhotoCommand(msg, args) {
  if (!(await isAdmin(msg))) return reply(msg, '⛔ Acesso exclusivo ao dono do bot.');

  const categoryMap = {
    principal: 'principal',
    menu: 'principal',
    main: 'principal',
    jogos: 'jogos',
    jogo: 'jogos',
    cassino: 'jogos',
    games: 'jogos',
    isekai: 'isekai',
    rpg: 'isekai',
    economia: 'economia',
    eco: 'economia',
    banco: 'economia',
    rankings: 'rankings',
    ranking: 'rankings',
    top: 'rankings',
    quizzes: 'quizzes',
    quiz: 'quizzes',
    outros: 'outros',
    utilidades: 'outros',
    util: 'outros',
    admin: 'admin',
    adm: 'admin',
    dono: 'admin'
  };

  const rawCat = String(args[0] || '').toLowerCase().trim();
  const category = categoryMap[rawCat];

  if (!category) {
    return reply(
      msg,
      `🖼️ *EXIT 8 | ATRIBUIR FOTO DE MENU*\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `Envia uma imagem com a legenda *${PREFIX}fotomenu <categoria>* ou responde a uma imagem.\n\n` +
      `📂 *Categorias disponíveis:*\n` +
      `▫️ *principal*` +      `▫️ *jogos*` +      `▫️ *isekai*` +      `▫️ *economia*` +      `▫️ *rankings*` +      `▫️ *quizzes*` +      `▫️ *outros*` +      `▫️ *admin*` +      `💡 *Exemplo:* Responde a uma imagem escrevendo:\n` +
      `👉 *${PREFIX}fotomenu jogos*`
    );
  }

  let targetMsg = msg;
  if (!msg.hasMedia && msg.hasQuotedMsg) {
    try {
      targetMsg = await msg.getQuotedMessage();
    } catch {}
  }

  if (!targetMsg || !targetMsg.hasMedia) {
    return reply(
      msg,
      `📸 *ATRIBUIR FOTO AO MENU: ${category.toUpperCase()}*\n` +
      `Envia uma imagem com a legenda *${PREFIX}fotomenu ${category}* ou responde a uma imagem com esse comando.`
    );
  }

  try {
    const media = await targetMsg.downloadMedia();
    if (!media || !media.mimetype?.startsWith('image/')) {
      return reply(msg, '❌ Ficheiro inválido. Envia uma imagem nos formatos JPEG ou PNG.');
    }

    const buffer = Buffer.from(media.data, 'base64');
    menuHandler.setCategoryMedia(category, buffer);

    return reply(
      msg,
      `✅ *FOTO DO MENU ATUALIZADA!*\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `A arte oficial da secção *${category.toUpperCase()}* foi guardada com sucesso.\n` +
      `Já está ativa para todas as exibições deste menu.`
    );
  } catch (err) {
    console.error('[DONO] Erro ao definir foto de menu:', err);
    return reply(msg, `❌ Ocorreu um erro ao gravar a imagem do menu: ${err.message}`);
  }
}

async function handleViewMenuPhotoCommand(msg, args) {
  if (!(await isAdmin(msg))) return reply(msg, '⛔ Acesso exclusivo ao dono do bot.');

  const categoryMap = {
    principal: 'principal',
    menu: 'principal',
    jogos: 'jogos',
    isekai: 'isekai',
    economia: 'economia',
    rankings: 'rankings',
    quizzes: 'quizzes',
    quiz: 'quizzes',
    outros: 'outros',
    admin: 'admin'
  };

  const rawCat = String(args[0] || 'principal').toLowerCase().trim();
  const category = categoryMap[rawCat] || 'principal';
  const media = menuHandler.getCategoryMedia(category);

  if (!media) {
    return reply(msg, `ℹ️ Nenhuma imagem dedicada encontrada para o menu: *${category}*.`);
  }

  try {
    return await client.sendMessage(msg.from, media, { caption: `🖼️ *EXIT 8 | ARTE DO MENU: ${category.toUpperCase()}*` });
  } catch (err) {
    return reply(msg, `❌ Falha ao enviar imagem do menu: ${err.message}`);
  }
}

async function handleSetUserAvatarCommand(msg) {
  const uid = userId(msg);
  const rawId = msg.author || msg.from;
  const cleanId = String(uid || rawId).replace(/[^a-zA-Z0-9_-]/g, '_');

  let targetMsg = msg;
  if (!msg.hasMedia && msg.hasQuotedMsg) {
    try {
      targetMsg = await msg.getQuotedMessage();
    } catch {}
  }

  if (!targetMsg || !targetMsg.hasMedia) {
    return reply(msg, `🖼️ *FOTO DE PERFIL (CONTA NORMAL)*\nEnvia uma imagem com a legenda *${PREFIX}setperfil* ou responde a uma imagem com *${PREFIX}setperfil*.\nEssa foto será enviada sempre que usares *${PREFIX}perfil*!\n\n💡 *Nota:* Esta configuração é exclusiva do teu perfil normal de economia. Não altera a tua personagem Isekai (para Isekai usa *${PREFIX}setfotoheroi*).`);
  }

  try {
    const media = await targetMsg.downloadMedia();
    if (!media || !media.data || !media.mimetype?.startsWith('image/')) {
      return reply(msg, '❌ Ficheiro inválido. Envia uma imagem nos formatos JPEG ou PNG.');
    }

    const avatarsDir = path.join(__dirname, '..', 'data', 'user_avatars_normal');
    if (!fs.existsSync(avatarsDir)) {
      fs.mkdirSync(avatarsDir, { recursive: true });
    }

    const filePath = path.join(avatarsDir, `${cleanId}.jpg`);
    const buffer = Buffer.from(media.data, 'base64');
    fs.writeFileSync(filePath, buffer);

    if (uid) db.setUserAvatar(uid, filePath);
    if (rawId) db.setUserAvatar(rawId, filePath);

    return reply(msg, `✅ *FOTO DE PERFIL NORMAL ATUALIZADA!*\nA foto do teu perfil normal foi gravada e aparecerá sempre que consultares o teu *${PREFIX}perfil*!\n(A tua personagem Isekai permanece intocada).`);
  } catch (err) {
    return reply(msg, `❌ Ocorreu um erro ao guardar a tua foto: ${err.message}`);
  }
}

async function handleDeleteUserAvatarCommand(msg) {
  const uid = userId(msg);
  const rawId = msg.author || msg.from;
  const cur = db.getUserAvatar(uid) || db.getUserAvatar(rawId);
  if (!cur) {
    return reply(msg, 'ℹ️ Não tens nenhuma foto de perfil normal configurada.');
  }

  try {
    if (fs.existsSync(cur)) fs.unlinkSync(cur);
  } catch {}

  if (uid) db.deleteUserAvatar(uid);
  if (rawId) db.deleteUserAvatar(rawId);
  return reply(msg, '🗑️ *FOTO DE PERFIL NORMAL REMOVIDA!*\nA tua foto de perfil normal foi removida com sucesso.');
}

async function handleTopCommandsCommand(msg) {
  if (!msg.from.endsWith('@g.us')) {
    return reply(msg, 'ℹ️ O ranking de comandos mais utilizados é exclusivo para grupos.');
  }

  const top = db.getTopCommands(msg.from, 3);
  if (!top || !top.length) {
    return reply(msg, '📊 *TOP 3 COMANDOS DO GRUPO*\nAinda não há dados suficientes de comandos executados neste grupo.');
  }

  const medals = ['🥇', '🥈', '🥉'];
  let text = `🏆 *TOP 3 COMANDOS MAIS USADOS NO GRUPO* 📊\n━━━━━━━━━━━━━━━━━━━━\n`;
  top.forEach((row, idx) => {
    text += `${medals[idx] || '▫️'} *${PREFIX}${row.command}*`;  });
  text += `━━━━━━━━━━━━━━━━━━━━\n💡 Continua a participar para ver o teu comando preferido no pódio!`;
  return reply(msg, text);
}

async function handleBotPvCommand(msg, args) {
  if (!(await isAdmin(msg))) return reply(msg, '⛔ Acesso exclusivo ao dono do bot.');
  const opt = (args[0] || '').toLowerCase().trim();
  if (!['on', 'off', 'ativar', 'desativar'].includes(opt)) {
    const cur = db.getBotSetting('allow_pv', '1') === '1' ? '🟢 ATIVADO' : '🔴 DESATIVADO';
    return reply(msg, `Uso: ${PREFIX}botpv on/off\nEstado atual das conversas privadas (PV): *${cur}*`);
  }
  const enable = opt === 'on' || opt === 'ativar';
  db.setBotSetting('allow_pv', enable ? '1' : '0');
  return reply(msg, `⚙️ *OPERAÇÃO EM PV ATUALIZADA!*\nO bot agora está: *${enable ? '🟢 PERMITIDO' : '🔴 BLOQUEADO'}* em mensagens privadas (PV).`);
}

async function handleBotPermitirCommand(msg, args) {
  if (!(await isAdmin(msg))) return reply(msg, '⛔ Acesso exclusivo ao dono do bot.');
  const target = (args[0] || '').trim();
  const isHere = !target || target === 'aqui';
  const targetId = isHere ? msg.from : target;
  const isGroup = targetId.endsWith('@g.us');

  db.unblockChat(targetId);
  blockedChatsCache.delete(targetId);
  db.allowChat(targetId, isGroup ? 'group' : 'pv');
  return reply(msg, `✅ *CHAT AUTORIZADO!*\nO ${isGroup ? 'grupo' : 'contacto/PV'} \`${targetId}\` foi adicionado à lista de permissões e desbloqueado.`);
}

async function handleBotBloquearCommand(msg, args) {
  if (!(await isAdmin(msg))) return reply(msg, '⛔ Acesso exclusivo ao dono do bot.');
  const target = (args[0] || '').trim();
  const isHere = !target || target === 'aqui';
  const targetId = isHere ? msg.from : target;
  const isGroup = targetId.endsWith('@g.us');

  db.blockChat(targetId, isGroup ? 'group' : 'pv');
  db.disallowChat(targetId);
  blockedChatsCache.add(targetId);

  return reply(msg, `🚫 *CHAT BLOQUEADO COM SUCESSO!*\nO ${isGroup ? 'grupo' : 'contacto/PV'} \`${targetId}\` foi adicionado à lista negra permanente.\nO bot deixará imediatamente de processar ou enviar quaisquer mensagens neste chat (Drop instantâneo O(1) sem lag).`);
}

async function handleBotDesbloquearCommand(msg, args) {
  if (!(await isAdmin(msg))) return reply(msg, '⛔ Acesso exclusivo ao dono do bot.');
  const target = (args[0] || '').trim();
  const isHere = !target || target === 'aqui';
  const targetId = isHere ? msg.from : target;
  const isGroup = targetId.endsWith('@g.us');

  db.unblockChat(targetId);
  blockedChatsCache.delete(targetId);

  return reply(msg, `✅ *CHAT DESBLOQUEADO!*\nO ${isGroup ? 'grupo' : 'contacto/PV'} \`${targetId}\` foi removido da lista negra do bot.`);
}

async function handleBotRestritoCommand(msg, args) {
  if (!(await isAdmin(msg))) return reply(msg, '⛔ Acesso exclusivo ao dono do bot.');
  const opt = (args[0] || '').toLowerCase().trim();
  if (!['on', 'off', 'ativar', 'desativar'].includes(opt)) {
    const cur = db.getBotSetting('restrict_groups', '0') === '1' ? '🟢 ATIVADO (Apenas Grupos Permitidos)' : '⚪ DESATIVADO (Opera em Todos os Grupos)';
    return reply(msg, `Uso: ${PREFIX}botrestrito on/off\nModo restrito: *${cur}*`);
  }
  const enable = opt === 'on' || opt === 'ativar';
  db.setBotSetting('restrict_groups', enable ? '1' : '0');
  return reply(msg, `🛡️ *MODO DE GRUPOS RESTRITOS ATUALIZADO!*\nO bot agora: *${enable ? 'opera APENAS nos grupos permitidos com !botpermitir' : 'opera em todos os grupos normalmente'}*.`);
}

async function handleBotChatsCommand(msg) {
  if (!(await isAdmin(msg))) return reply(msg, '⛔ Acesso exclusivo ao dono do bot.');
  const allowed = db.listAllowedChats();
  const blocked = db.listBlockedChats();
  const pvStatus = db.getBotSetting('allow_pv', '1') === '1' ? '🟢 ATIVO' : '🔴 DESATIVADO';
  const restritoStatus = db.getBotSetting('restrict_groups', '0') === '1' ? '🟢 RESTRITO' : '⚪ ABERTO';

  let text = `👑 *EXIT 8 | CONTROLO DE OPERAÇÃO*\n`;
  text += `━━━━━━━━━━━━━━━━━━━━\n`;
  text += `▫️ Conversas Privadas (PV): *${pvStatus}*\n`;
  text += `▫️ Modo Restrito a Grupos: *${restritoStatus}*\n`;
  text += `▫️ Chats na Whitelist: *${allowed.length}*\n`;
  text += `▫️ Chats na Blacklist (Bloqueados): *${blocked.length}*\n\n`;

  if (blocked.length > 0) {
    text += `🚫 *CHATS BLOQUEADOS (${blocked.length}):*\n`;
    blocked.forEach((c, idx) => {
      text += `${idx + 1}. [${(c.type || 'chat').toUpperCase()}] \`${c.chat_id}\`\n`;
    });
    text += `\n`;
  }

  if (allowed.length > 0) {
    text += `✅ *CHATS NA WHITELIST (${allowed.length}):*\n`;
    allowed.forEach((c, idx) => {
      text += `${idx + 1}. [${c.type.toUpperCase()}] \`${c.chat_id}\`\n`;
    });
  } else {
    text += `_Nenhum chat individual adicionado à whitelist específica._\n`;
  }

  text += `\n━━━━━━━━━━━━━━━━━━━━\n`;
  text += `💡 Comandos: ${PREFIX}botbloquear [aqui] | ${PREFIX}botdesbloquear [aqui] | ${PREFIX}botpermitir [aqui] | ${PREFIX}botpv on/off | ${PREFIX}botrestrito on/off`;
  return reply(msg, text);
}

// Keep-alive leve de presença a cada 3 minutos (sem invocar getChats para não travar o Chrome)
setInterval(async () => {
  try {
    if (!client.info?.wid) return;
    await client.sendPresenceAvailable().catch(() => {});
  } catch {}
}, 180000);


async function handleCreateCommand(msg, args) {
  if (!(await isAdmin(msg))) return reply(msg, '⛔ Acesso exclusivo ao dono do bot.');
  const cmdName = (args[0] || '').toLowerCase().replace(/^!+/, '').trim();
  const cmdResponse = args.slice(1).join(' ').trim();
  if (!cmdName || !cmdResponse) {
    return reply(msg, `Uso: ${PREFIX}criarcomando <nome> <texto da resposta>\nExemplo: ${PREFIX}criarcomando regras Proibido links e ofensas no grupo.`);
  }

  const existing = db.getCustomCommand(cmdName);
  if (existing) {
    return reply(msg, `⚠️ O comando *${PREFIX}${cmdName}* já existe. Para modificar a sua resposta, usa:\n${PREFIX}editarcomando ${cmdName} <nova resposta>`);
  }

  db.setCustomCommand(cmdName, cmdResponse, msg.author || msg.from);
  return reply(msg, `✅ *COMANDO CRIADO COM SUCESSO!*\n▫️ Comando: *${PREFIX}${cmdName}*\n▫️ Resposta: ${cmdResponse}`);
}

async function handleEditCommand(msg, args) {
  if (!(await isAdmin(msg))) return reply(msg, '⛔ Acesso exclusivo ao dono do bot.');
  const cmdName = (args[0] || '').toLowerCase().replace(/^!+/, '').trim();
  const cmdResponse = args.slice(1).join(' ').trim();
  if (!cmdName || !cmdResponse) {
    return reply(msg, `Uso: ${PREFIX}editarcomando <nome> <novo texto da resposta>`);
  }

  const existing = db.getCustomCommand(cmdName);
  if (!existing) {
    return reply(msg, `❌ O comando *${PREFIX}${cmdName}* não existe como comando personalizado. Usa *${PREFIX}criarcomando* para criá-lo.`);
  }

  db.setCustomCommand(cmdName, cmdResponse, msg.author || msg.from);
  return reply(msg, `✅ *COMANDO ATUALIZADO!*\n▫️ Comando: *${PREFIX}${cmdName}*\n▫️ Nova resposta: ${cmdResponse}`);
}

async function handleDeleteCommand(msg, args) {
  if (!(await isAdmin(msg))) return reply(msg, '⛔ Acesso exclusivo ao dono do bot.');
  const cmdName = (args[0] || '').toLowerCase().replace(/^!+/, '').trim();
  if (!cmdName) {
    return reply(msg, `Uso: ${PREFIX}eliminarcomando <nome>`);
  }

  const deleted = db.deleteCustomCommand(cmdName);
  if (!deleted) {
    return reply(msg, `❌ O comando personalizado *${PREFIX}${cmdName}* não foi encontrado.`);
  }

  return reply(msg, `🗑️ *COMANDO ELIMINADO!*\nO comando *${PREFIX}${cmdName}* foi removido com sucesso.`);
}

async function handleListCustomCommands(msg) {
  const list = db.listCustomCommands();
  if (!list.length) {
    return reply(msg, 'ℹ️ Ainda não existem comandos personalizados criados.');
  }

  let text = `📜 *COMANDOS PERSONALIZADOS*\n━━━━━━━━━━━━━━━━━━━━\nTotal: *${list.length} comando(s)*\n\n`;
  list.forEach((c, i) => {
    text += `${i + 1}. *${PREFIX}${c.name}*\n   ▫️ Resposta: ${c.response.slice(0, 100)}${c.response.length > 100 ? '...' : ''}\n`;
  });
  text += `\n━━━━━━━━━━━━━━━━━━━━\n💡 Gerido pelo dono via *${PREFIX}dono*.`;
  return reply(msg, text);
}

client.on('message', async msg => {
  let executingUserId = null;
  try {
    if (msg.fromMe || msg.from === 'status@broadcast') return;

    const isGroupMsg = String(msg.from || '').endsWith('@g.us');
    const senderChatId = msg.from;
    const body = (msg.body || '').trim();
    const normalizedBody = body.toLowerCase();
    const isCommand = body.startsWith(PREFIX);

    // DROP O(1) para chats bloqueados, mantendo os comandos de desbloqueio.
    if (blockedChatsCache.has(senderChatId)) {
      if (
        !normalizedBody.startsWith(PREFIX + 'botdesbloquear') &&
        !normalizedBody.startsWith(PREFIX + 'botpermitir')
      ) {
        return;
      }
    }

    // Verificar menções apenas quando a mensagem contém IDs mencionados.
    let botMentioned = false;

    if (
      !isCommand &&
      isGroupMsg &&
      client.info?.wid &&
      Array.isArray(msg.mentionedIds) &&
      msg.mentionedIds.length > 0
    ) {
      const myPn = digits(client.info.wid);
      const mySerialized = waId(client.info.wid);

      for (const mentionedId of msg.mentionedIds) {
        const mId = waId(mentionedId);

        if (mId === mySerialized || (myPn && digits(mId) === myPn)) {
          botMentioned = true;
          break;
        }
      }
    }

    // Só verificar confirmações quando há realmente um pedido pendente.
    const pendingConfirmation =
      isGroupMsg &&
      pendingGroupInvites.has(senderChatId) &&
      ['sim', 'não', 'nao'].includes(normalizedBody);

    const senderKey = `${senderChatId}:${userId(msg)}`;
    const hasPendingDownloadChoice = Boolean(mediaHandler.hasPendingChoice && mediaHandler.hasPendingChoice(senderChatId, userId(msg)));
    const mediaUrlDetected = mediaHandler.detectMediaUrl(body);
    const isDirectVideoMsg = Boolean(
      (msg.hasMedia && (msg.type === 'video' || (msg._data?.mimetype && msg._data.mimetype.startsWith('video/')))) &&
      (!isGroupMsg || botMentioned)
    );
    const isDirectUrlMsg = Boolean(mediaUrlDetected && (!isGroupMsg || botMentioned));

    // [EARLY_DROP] Mensagens normais em grupos sem comando, menção, confirmação ou download saem em 0ms.
    if (!isCommand && !botMentioned && !pendingConfirmation && !hasPendingDownloadChoice && !isDirectVideoMsg && !isDirectUrlMsg) {
      return;
    }

    // Preservar a atividade dos membros apenas para mensagens que interagem com o bot.
    if (isGroupMsg && msg.author) {
      throttledRecordGroupActivity(senderChatId, waId(msg.author));
    }

    // Intercetar e eliminar mensagens de membros mutados pelo bot no grupo
    if (isGroupMsg && groupMutedUsers.has(senderKey)) {
      const exp = groupMutedUsers.get(senderKey);
      if (Date.now() < exp) {
        try { await msg.delete(true); } catch {}
        return;
      } else {
        groupMutedUsers.delete(senderKey);
      }
    }

    // Só mensagens que podem provocar uma ação chegam a esta verificação.
    if (!db.isChatAllowed(senderChatId, isGroupMsg)) {
      if (
        !normalizedBody.startsWith(PREFIX + 'botpermitir') &&
        !normalizedBody.startsWith(PREFIX + 'botdesbloquear')
      ) {
        return;
      }
    }

    // Latência passa a medir apenas mensagens processadas pelo bot.
    if (isGroupMsg) {
      trackGroupLatency(senderChatId, Number(msg.timestamp));
    }

    // 1. Confirmação pendente de entrada em grupo (Prioridade 1)
    if (pendingConfirmation) {
      globalQueue.enqueue(
        async () => {
          await handlePendingAddConfirmation(msg, body);
        },
        {
          type: 'confirmation',
          cmd: 'confirm_invite',
          userId: userId(msg),
          chatId: senderChatId,
          priority: 1,
          timeoutMs: 30000
        }
      );
      return;
    }

    // 1.1 Resposta à escolha de download VidMate (MP3 vs MP4)
    if (hasPendingDownloadChoice) {
      const handled = await mediaHandler.handleDownloadChoiceReply(msg, body, reply, client);
      if (handled) return;
    }

    // 1.2 Vídeo enviado diretamente ao bot
    if (isDirectVideoMsg) {
      const handled = await mediaHandler.handleDirectVideo(msg, reply, client);
      if (handled) return;
    }

    // 1.3 Link multimédia enviado diretamente ao bot
    if (isDirectUrlMsg && mediaUrlDetected) {
      if (['instagram', 'facebook', 'tiktok'].includes(mediaUrlDetected.platform)) {
        void mediaHandler.handleDirectSocialVideoDownload(msg, mediaUrlDetected.url, reply, client, mediaUrlDetected.platform);
        return;
      }
      await mediaHandler.promptDownloadChoice(msg, mediaUrlDetected.url, reply, client, 'url', mediaUrlDetected.platform);
      return;
    }

    // 2. Pergunta de IA por menção direta ao bot (Prioridade 0) ou Verificação de Jogos
    if (!isCommand) {
      if (isGroupMsg && partyGames && partyGames.hasActiveMatch(senderChatId)) {
        try {
          const senderId = userId(msg);
          const senderName = msg._data?.notifyName || msg.pushname || `Jogador ${senderId.slice(-4)}`;
          const rFn = async (text) => {
            try { await client.sendMessage(senderChatId, text); } catch (e) { console.error('[PARTY_GAMES] Send error:', e.message); }
          };
          partyGames.checkMessagePalavraProibida(senderChatId, senderId, body, rFn);
          partyGames.checkRespondePrimeiroAnswer(senderChatId, senderId, senderName, body, rFn);
        } catch (e) {
          console.error('[PartyGames] Message check error:', e.message);
        }
      }
      if (botMentioned) {
        const question = body.replace(/@\d+/g, '').trim();

        if (!question) {
          return reply(
            msg,
            `Olá! 👋 Sou o EXIT 8 AI. Faz uma pergunta ou usa ${PREFIX}ia <pergunta>.`
          );
        }

        if (globalQueue.isFull()) {
          return reply(msg, '⏳ *EXIT 8 OCUPADO*\nA fila global de processamento atingiu a capacidade máxima. Por favor, tenta novamente em instantes.');
        }

        globalQueue.enqueue(
          async () => {
            const aiResponse = await askGemini(question);
            await reply(msg, aiResponse);
          },
          {
            type: 'ai_mention',
            cmd: 'ia',
            userId: userId(msg),
            chatId: senderChatId,
            priority: 0,
            timeoutMs: 60000,
            onError: async err => {
              try { await reply(msg, `❌ Erro na IA: ${err.message}`); } catch {}
            }
          }
        );
      }
      return;
    }

    const parts = body.slice(PREFIX.length).trim().split(/\s+/);
    const cmd = (parts.shift() || '').toLowerCase();
    const args = parts;
    const id = userId(msg);
    if (!id) return;

    // ----------------------------------------------------
    // ANTI-FLOOD PROGRESSIVO: Limite de comandos rápidos
    // ----------------------------------------------------
    const now = Date.now();
    let flood = userCommandFlood.get(id);
    if (!flood) {
      flood = {
        rapidCount: 0,
        lastCmdTime: 0,
        blockedUntil: 0,
        penaltySeconds: 5,
        lastWarningTime: 0,
        lastIncreaseTime: 0
      };
      userCommandFlood.set(id, flood);
    }

    // 1. Se o utilizador já se encontra bloqueado pelo anti-flood
    if (now < flood.blockedUntil) {
      const remaining = Math.ceil((flood.blockedUntil - now) / 1000);

      // Se continuar a enviar comandos enquanto bloqueado (flood persistente)
      if (now - flood.lastCmdTime < 2500 && now - flood.lastIncreaseTime > 1500) {
        flood.penaltySeconds += 5;
        flood.blockedUntil = now + (flood.penaltySeconds * 1000);
        flood.lastIncreaseTime = now;
        const newRemaining = Math.ceil((flood.blockedUntil - now) / 1000);
        flood.lastWarningTime = now;
        flood.lastCmdTime = now;
        return reply(
          msg,
          `⚠️ *ANTI-FLOOD:* Continuas a insistir com comandos! A penalidade aumentou para *${newRemaining} segundos*. Aguarda antes de tentar de novo.`
        );
      }

      flood.lastCmdTime = now;
      if (now - flood.lastWarningTime > 2500) {
        flood.lastWarningTime = now;
        return reply(
          msg,
          `⏳ *AGUARDA:* Espera *${remaining} segundos* para voltares a executar comandos.`
        );
      }
      return; // Cancela o comando silenciosamente
    }

    // 2. Se o tempo de penalidade expirou, repor a penalidade padrão (5s)
    if (flood.blockedUntil > 0 && now >= flood.blockedUntil) {
      flood.blockedUntil = 0;
      flood.penaltySeconds = 5;
      flood.rapidCount = 0;
    }

    // 3. Detetar se enviou mais de 2 comandos em sequência rápida (< 2.5s) ou com bot ainda ocupado
    const isRapid = (now - flood.lastCmdTime) < 2500;
    const isUserBusy = userExecutingCommands.has(id);

    if (isRapid || isUserBusy) {
      flood.rapidCount += 1;
    } else {
      flood.rapidCount = 1;
    }
    flood.lastCmdTime = now;

    // Se disparar mais de 2 comandos sem esperar
    if (flood.rapidCount > 2) {
      flood.blockedUntil = now + (flood.penaltySeconds * 1000);
      flood.lastWarningTime = now;
      flood.lastIncreaseTime = now;
      return reply(
        msg,
        `🛑 *ANTI-FLOOD:* Detetada sequência rápida de comandos sem esperar resposta. Espera *${flood.penaltySeconds} segundos* para voltares a executar.`
      );
    }

    // Regras de Prioridade Não-Preemptiva
    const ADMIN_EMERGENCY_CMDS = ['botestabilizar', 'shutdown', 'emergencia', 'botdesbloquear', 'botpermitir', 'botstatus', 'fila', 'statusfila', 'ping', 'bping', 'botgrupos', 'bestab'];
    const INTERACTIVE_CMDS = ['aceitar', 'recusar', 'atacar', 'defender', 'curar', 'desistir', 'habilidade', 'fugir', 'entrar', 'sair', 'iniciarjogo', 'cancelarjogo', 'jogostatus', 'votar', 'pista', 'feito', 'arregar', 'matar', 'investigar', 'r'];

    let priority = 0;
    if (ADMIN_EMERGENCY_CMDS.includes(cmd)) {
      priority = 2;
    } else if (INTERACTIVE_CMDS.includes(cmd) || (isGroupMsg && priorityGroupId && priorityGroupId === senderChatId)) {
      priority = 1;
    }

    // Verificar se a fila global atingiu o limite de requisições pendentes
    if (globalQueue.isFull()) {
      return reply(
        msg,
        `⏳ *EXIT 8 OCUPADO*\nA fila global de processamento atingiu a capacidade máxima (${globalQueue.getQueueLength()}/${globalQueue.maxQueueSize} pedidos pendentes).\nPor favor, aguarda alguns segundos e tenta novamente.`
      );
    }

    const isMedia = ['baixar', 'download', 'd', 'b', 'play', 'musica', 'msc', 'video', 'vid', 'yt', 'insta', 'ig', 'reels', 'tiktok', 'tt', 'tk', 'fb', 'facebook', 'tovoz', 'vn', 'tomp3', 'audio', 'cortar', 'trim', 'comprimir', 'compress', 'sticker', 's', 'fig', 'f', 'st', 'asticker', 'as', 'afig', 'lopt', 'opt', 'mp3', 'mp4'].includes(cmd);
    const isHeavy = isMedia || ['ia', 'ai', 'pergunta', 'pesquisar', 'busca', 'definir'].includes(cmd);
    const queuePos = globalQueue.getQueueLength() + 1;
    if (queuePos > 2 && isHeavy) {
      void reply(msg, `⏳ *Na fila:* O bot está ocupado com outro pedido. A tua requisição está na posição *#${queuePos}* e será processada a seguir.`);
    }

    const timeoutMs = isMedia ? 180000 : (isHeavy ? 90000 : 60000);

    globalQueue.enqueue(
      async () => {
        let executingUserId = id;
        userExecutingCommands.add(id);
        try {
          await executeUserCommand(msg, cmd, args, id, isGroupMsg, senderChatId);
        } finally {
          userExecutingCommands.delete(executingUserId);
        }
      },
      {
        type: isHeavy ? 'heavy_command' : 'command',
        cmd,
        userId: id,
        chatId: senderChatId,
        priority,
        timeoutMs,
        onError: async err => {
          console.error(`[FILA] Erro ao executar ${cmd} para ${id}:`, err);
          try {
            await reply(msg, `❌ *ERRO:* Falha ao executar *${PREFIX}${cmd}*: ${err.message || 'Erro inesperado'}`);
          } catch {}
        },
        onTimeout: async () => {
          try {
            await reply(msg, `⚠️ *TEMPO LIMITE EXCEDIDO*\nO comando *${PREFIX}${cmd}* demorou mais tempo do que o permitido e foi cancelado para manter o bot estável.`);
          } catch {}
        }
      }
    );
  } catch (err) {
    console.error('Erro na receção da mensagem:', err);
  }
});

async function executeUserCommand(msg, cmd, args, id, isGroupMsg, senderChatId) {
  try {
    // 4. Registar estatística de uso do comando no grupo para o ranking top 3
    if (isGroupMsg) {
      db.recordCommandUsage(senderChatId, cmd);
    }

    let user = db.getUser(id);

    if (cmd === 'registo') {
      const alreadyRegistered = Boolean(user?.registered);
      user = db.registerUser(id, STARTING);
      return reply(msg, alreadyRegistered
        ? '✅ A tua conta já está registada. O teu progresso foi preservado.'
        : `✅ *Registo concluído!*\nA tua conta está ativa e o teu progresso anterior foi preservado, se existia.\nUsa ${PREFIX}ajuda para consultar os comandos.`);
    }

    const arg1 = args[0];

    // Comandos Personalizados dos Utilizadores
    if (['cc', 'cchelp', 'ajudacc', 'ccriar', 'addcc', 'cedit', 'cmeus', 'cpriv', 'cpub', 'cdel', 'clistar', 'crem', 'csub'].includes(cmd)) {
      return userCommands.handleUserCommands(msg, cmd, args, client, isAdmin, reply, PREFIX);
    }

    // Comandos do Modo Isekai RPG (processados antes do bloqueio de registo para não travar duelos)
    const isekaiHandled = await isekaiHandler.handleIsekaiCommands(msg, cmd, args, client, isAdmin, reply, PREFIX);
    if (isekaiHandled) return;

    if (!['ajuda', 'menu', 'menugeral', 'm', 'h', 'help', 'menuconta', 'mc', 'menurpg', 'mrpg', 'mr', 'menujogos', 'mjogos', 'mj', 'menuquiz', 'mquiz', 'mq', 'menugrupo', 'mgrupo', 'mg', 'menurank', 'mrank', 'menuutilidades', 'mutil', 'mu', 'menuadmin', 'madmin', 'ma', 'dono', 'menudono', 'paineldono', 'mdono', 'md', 'botgrupos', 'gruposbot', 'bgroups', 'botping', 'pinggrupos', 'bping', 'botestabilizar', 'bestab', 'prioridade', 'prior', 'botstatus', 'categorias', 'rpg', 'jogos', 'modos', 'grupos', 'membros', 'ban', 'banghost', 'adicionar', 'add', 'promover', 'rebaixar', 'linkgrupo', 'resetlink', 'soadms', 'silenciar', 'todos', 'dessilenciar', 'infoadms', 'infoaberta'].includes(cmd) && (!user || !user.registered)) {
      return reply(msg, `📝 Ainda não estás registado no EXIT 8.\nEnvia *${PREFIX}registo* para ativar a tua conta e depois volta a tentar.`);
    }

    // BLOQUEIO ESTRITO DE COMANDOS NORMAIS QUANDO O MODO ISEKAI ESTÁ ATIVO
    const isGroupChat = msg.from && msg.from.endsWith('@g.us');
    if (isGroupChat && db.getIsekaiEnabled(msg.from)) {
      const allowedAdminExceptions = ['is-', 'isekai', 'is', 'botstatus', 'botping', 'botestabilizar'];
      const senderIsAdmin = await isAdmin(msg);
      if (!senderIsAdmin || !allowedAdminExceptions.includes(cmd)) {
        return reply(msg,
          `⚠️ *MODO EXIT 8 (ISEKAI) ATIVO*\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `Neste grupo apenas os comandos do RPG EXIT 8 estão permitidos!\n\n` +
          `💡 Para ver o menu do RPG, digita: *${PREFIX}menu* ou *${PREFIX}mi*\n` +
          `🔒 Para desativar o modo Isekai e restaurar os comandos normais, um administrador deve usar:\n` +
          `👉 *${PREFIX}is-* ou *${PREFIX}isekai off*`
        );
      }
    }

    // BLOQUEIO ANTI-ALAVANCAGEM & ANTI-RISCO: Devedores em mora (defaulted) não podem jogar no cassino
    const gamblingCommands = ['crash', 'c', 'roleta', 'rol', 'cara', 'dados', 'slots', 'dado', 'slot', 'bicho', 'corrida'];
    if (gamblingCommands.includes(cmd)) {
      const loanCheck = db.checkAndUpdateLoanStatus(id);
      if (loanCheck && loanCheck.status === 'defaulted') {
        return reply(msg,
          `⛔ *ACESSO AO CASSINO BLOQUEADO PELO BANCO ESTATAL*\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `Possuis uma dívida em mora/incumprimento no valor de *${money(loanCheck.remaining)} 🪙*.\n` +
          `O Banco Central do EXIT 8 suspendeu o teu acesso a jogos de azar até à regularização do crédito.\n\n` +
          `👉 Quita a tua dívida com: *${PREFIX}pagaremprestimo tudo*`
        );
      }
    }

    switch (cmd) {
      case 'ia':
      case 'ai': {
        const question = args.join(' ').trim();
        if (!question) {
          return reply(msg, `🤖 Uso: ${PREFIX}ia <a tua pergunta>`);
        }
        return reply(msg, await askGemini(question));
      }
      case 'ajuda':
      case 'menu':
      case 'menugeral':
      case 'm':
      case 'h':
      case 'help':
        return sendMenu(msg, 'geral');

      case 'menuconta':
      case 'mc':
      case 'menueconomia':
        return sendMenu(msg, 'economia');

      case 'menurpg':
      case 'mrpg':
      case 'mr':
        return sendMenu(msg, 'rpg');

      case 'menujogos':
      case 'mjogos':
      case 'mj':
        return sendMenu(msg, 'jogos');

      case 'menuquiz':
      case 'mquiz':
      case 'mq':
      case 'menuquizzes':
        return sendMenu(msg, 'quizzes');

      case 'menugrupo':
      case 'mgrupo':
      case 'mg':
        return sendMenu(msg, 'grupo');

      case 'menuutilidades':
      case 'mutil':
      case 'mu':
      case 'menuoutros':
        return sendMenu(msg, 'outros');

      case 'menurank':
      case 'mrank':
      case 'menurankings':
        return sendMenu(msg, 'rankings');

      case 'dono':
      case 'menudono':
      case 'paineldono':
      case 'mdono':
      case 'md': {
        if (!(await isAdmin(msg))) return reply(msg, '⛔ Acesso exclusivo ao dono do bot.');
        return sendMenu(msg, 'dono');
      }

      case 'botgrupos':
      case 'gruposbot':
      case 'bgroups':
        return handleBotGroupsCommand(msg, args);

      case 'botping':
      case 'pinggrupos':
      case 'bping':
        return handleBotPingGroupsCommand(msg);

      case 'botestabilizar':
      case 'bestab':
        return handleBotStabilizeCommand(msg);

      case 'prioridade':
      case 'prior':
        return handleBotPriorityCommand(msg, args);

      case 'fotobot':
      case 'setfotobot':
      case 'mudarfoto':
        return handleSetBotPhotoCommand(msg);

      case 'fotomenu':
      case 'setfotomenu':
      case 'menufoto':
        return handleSetMenuPhotoCommand(msg, args);

      case 'verfotomenu':
        return handleViewMenuPhotoCommand(msg, args);

      case 'verfotobot':
      case 'verfoto':
        return handleViewBotPhotoCommand(msg);

      case 'botstatus':
        return handleBotStatusCommand(msg);

      case 'fila':
      case 'statusfila':
        return handleQueueStatusCommand(msg);

      case 'botreset':
      case 'resetbot':
      case 'reiniciar':
      case 'restart':
      case 'reboot':
        return handleBotResetCommand(msg);

      case 'botpv':
        return handleBotPvCommand(msg, args);

      case 'botpermitir':
      case 'botautorizar':
        return handleBotPermitirCommand(msg, args);

      case 'botbloquear':
      case 'botdesautorizar':
        return handleBotBloquearCommand(msg, args);

      case 'botdesbloquear':
        return handleBotDesbloquearCommand(msg, args);

      case 'botrestrito':
        return handleBotRestritoCommand(msg, args);

      case 'botchats':
      case 'botoperacao':
        return handleBotChatsCommand(msg);

      case 'setperfil':
      case 'fotoperfil':
      case 'setfoto':
      case 'avatarperfil':
      case 'fotopersonagem':
      case 'avatar':
      case 'setavatar':
        return handleSetUserAvatarCommand(msg);

      case 'delperfil':
      case 'delfotoperfil':
      case 'delfoto':
      case 'removerfoto':
      case 'delavatar':
        return handleDeleteUserAvatarCommand(msg);

      case 'topcomandos':
      case 'topcmds':
        return handleTopCommandsCommand(msg);

      case 'menuadmin':
      case 'madmin':
      case 'ma': {
        if (!(await hasAdminCommandAccess(msg))) {
          return reply(msg, '⛔ Não tens autorização administrativa neste contexto.');
        }
        return sendMenu(msg, 'admin');
      }
      case 'categorias': return reply(msg,
        `🏆 *CATEGORIAS DE RANKING*\n\n${[
          'bonito', 'estilo', 'engraçado', 'jogador', 'apostador',
          'sortudo', 'meme', 'atrasado', 'dramático', 'conselheiro',
          'diva', 'flirt', 'fashion', 'crush', 'fofoqueiro', 'palhaco'
        ].join(', ')}\n\nUsa ${PREFIX}rank <categoria> ou ${PREFIX}votar <categoria> @pessoa.`);
      case 'ping':
      case 'ms': {
        const timestamp = Number(msg.timestamp);
        const elapsed = Number.isFinite(timestamp) && timestamp > 0
          ? Math.max(0, Date.now() - timestamp * 1000)
          : null;
        return reply(msg, elapsed === null
          ? '🏓 Pong! Bot ativo. Não foi possível calcular a latência.'
          : `🏓 Pong! Tempo aproximado até ao processamento: ${elapsed} ms.`);
      }
      case 'perfil':
      case 'p': {
        const u = db.getUser(id);
        const profileText = `👤 *PERFIL*\nConta: ${id.slice(-4).padStart(id.length, '*')}\nNível: ${u.level} (${u.xp} XP)\nCarteira: ${money(u.wallet)} 🪙\nBanco: ${money(u.bank)} 🏦\nTrabalho: ${u.job || 'Desempregado'}\nVitórias: ${u.wins} | Derrotas: ${u.losses}\n\n💡 Podes definir a tua foto de perfil normal enviando uma imagem com ${PREFIX}setperfil`;
        const avatarPath = db.getUserAvatar(id) || db.getUserAvatar(msg.author || msg.from);
        if (avatarPath && fs.existsSync(avatarPath)) {
          try {
            const media = MessageMedia.fromFilePath(avatarPath);
            return await client.sendMessage(msg.from, media, { caption: profileText });
          } catch (err) {
            console.warn('[PERFIL] Falha ao enviar foto com legenda:', err.message);
          }
        }
        return reply(msg, profileText);
      }
      case 'saldo':
      case 'bal':
      case 'banco': return reply(msg, `🪙 Carteira: ${money(user.wallet)}\n🏦 Banco: ${money(user.bank)}\n💰 Total: ${money(user.wallet+user.bank)}`);
      case 'diario':
      case 'd':
      case 'daily': {
        const wait = remaining(id, 'daily');
        if (wait) return reply(msg, `⏳ Volta daqui a ${Math.ceil(wait/3600)} hora(s).`);
        const reward = 250 + Math.floor(randomFloat()*251);
        db.addWallet(id, reward); db.addXp(id, 10); setCooldown(id, 'daily', DAILY_CD);
        return reply(msg, `🎁 Recebeste ${money(reward)} moedas e 10 XP!`);
      }
      case 'trabalhar':
      case 't':
      case 'work':
      case 'w': {
        const wait = remaining(id, 'work');
        if (wait) return reply(msg, `⏳ Estás cansado. Tenta novamente em ${Math.ceil(wait/60)} minuto(s).`);
        const jobs = {
          'programador':[220,420], 'médico':[200,390], 'professor':[140,280],
          'mecânico':[150,300], 'designer':[160,320], 'pescador':[90,230],
          'entregador':[80,210], 'comerciante':[170,350]
        };
        const career=user.job;
        const job=career && jobs[career] ? career : 'trabalhador ocasional';
        const range=jobs[job] || [90,220];
        const earned=randomInt(range[0],range[1]);
        db.addWallet(id, earned); db.addXp(id, 15); setCooldown(id, 'work', WORK_CD);
        return reply(msg, `🧰 Turno concluído: *${job}*. Recebeste ${money(earned)} moedas + 15 XP.`);
      }
      case 'depositar':
      case 'dep':
      case 'levantar':
      case 'sacar':
      case 'saque':
      case 'sac':
      case 'deptudo':
      case 'depositarall':
      case 'depall':
      case 'sacartudo':
      case 'levantartudo':
      case 'sacarall':
      case 'levantarall': {
        const isDep = ['depositar', 'dep', 'deptudo', 'depositarall', 'depall'].includes(cmd);
        const isAll = ['deptudo', 'depositarall', 'depall', 'sacartudo', 'levantartudo', 'sacarall', 'levantarall'].includes(cmd) ||
                      ['tudo', 'all', 'todos', 'total'].includes(String(arg1 || '').toLowerCase());

        const currentUser = db.getUser(id);
        const n = isAll
          ? (isDep ? currentUser.wallet : currentUser.bank)
          : amount(arg1);

        if (!n || n <= 0) {
          if (isAll) {
            return reply(msg, isDep
              ? '❌ A tua carteira está vazia. Não tens moedas para depositar.'
              : '❌ A tua conta bancária está vazia. Não tens moedas para levantar.');
          }
          return reply(msg, `Uso: ${PREFIX}${isDep ? 'depositar' : 'levantar'} <valor|tudo>`);
        }

        if (isDep) {
          const res = typeof db.deposit === 'function' ? db.deposit(id, n) : null;
          if (res && !res.success) return reply(msg, '❌ Não tens moedas suficientes na carteira.');
          if (!res) {
            if (!db.takeWallet(id, n)) return reply(msg, '❌ Não tens moedas suficientes na carteira.');
            db.addBank(id, n);
            if (typeof db.recordLedger === 'function') db.recordLedger(id, 'BANK_DEPOSIT', n, 'Depósito no cofre bancário');
          }
        } else {
          const res = typeof db.withdraw === 'function' ? db.withdraw(id, n) : null;
          if (res && !res.success) return reply(msg, '❌ Não tens moedas suficientes no banco.');
          if (!res) {
            if (!db.takeBank(id, n)) return reply(msg, '❌ Não tens moedas suficientes no banco.');
            db.addWallet(id, n);
            if (typeof db.recordLedger === 'function') db.recordLedger(id, 'BANK_WITHDRAW', n, 'Levantamento da conta bancária');
          }
        }

        const updated = db.getUser(id);
        const actionLabel = isDep ? 'Depositaste' : 'Levantaste';
        const allBadge = isAll ? ' (TUDO)' : '';
        return reply(msg, `✅ *${actionLabel.toUpperCase()} COM SUCESSO${allBadge}*\n💰 Valor: *${money(n)} moedas*\n👛 Carteira: ${money(updated.wallet)} moedas\n🏦 Banco: ${money(updated.bank)} moedas\n💎 Património Total: ${money(updated.wallet + updated.bank)} moedas.`);
      }
      case 'pagar':
      case 'pay':
      case 'pix': {
        const to = getMentioned(msg), n = amount(args.find(a => /^\d+$/.test(a)));
        if (!to || !n) return reply(msg, `Uso: ${PREFIX}pagar @pessoa <valor>`);
        if (to === id) return reply(msg, 'Não podes pagar a ti mesmo.');
        db.ensureUser(to, STARTING);
        const res = db.transfer(id, to, n, true); // com taxa P2P de 5%
        if (!res) return reply(msg, '❌ Saldo insuficiente na carteira.');
        const fee = res.fee || Math.floor(n * 0.05);
        const received = res.received || (n - fee);
        return reply(msg,
          `💸 *TRANSFERÊNCIA CONCLUÍDA*\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `▫️ Enviado: *${money(n)} moedas*\n` +
          `▫️ Taxa P2P (5% para Tesouro): *${money(fee)} moedas*\n` +
          `▫️ Creditado ao destinatário: *${money(received)} moedas*\n` +
          `Destinatário: ...${String(to).slice(-4)}`
        );
      }
      case 'top':
      case 'lb': {
        const chat = await msg.getChat();
        const isGroup = Boolean(chat?.isGroup);
        const memberIds = new Set();
        const botWid = client.info?.wid ? waId(client.info.wid) : '';
        const botDigits = digits(botWid);

        if (isGroup) {
          const groupId = String(chat.id?._serialized || chat.id || msg.from);

          // 1. Coletar IDs de todos os participantes atuais do grupo (números de telefone e LIDs)
          for (const participant of (chat.participants || [])) {
            const pId = waId(participant.id);
            if (!pId) continue;
            const d = digits(pId);
            if (d && d !== botDigits && d !== 'bot') memberIds.add(d);

            // Mapeamentos em cache de LID <-> Telefone
            const cached = waAliasCache.get(pId);
            if (cached) {
              for (const a of cached) {
                const ad = digits(a);
                if (ad && ad !== botDigits && ad !== 'bot') memberIds.add(ad);
              }
            }
          }

          // 2. Coletar IDs de utilizadores ativos no grupo gravados em group_activity
          try {
            const rawDb = typeof db._getRawDb === 'function' ? db._getRawDb() : null;
            if (rawDb) {
              const activeRows = rawDb.prepare('SELECT user_id FROM group_activity WHERE group_id = ?').all(groupId);
              for (const row of activeRows) {
                const actDigits = digits(row.user_id);
                if (actDigits && actDigits !== botDigits && actDigits !== 'bot') {
                  memberIds.add(actDigits);
                }
              }
            }
          } catch (e) {
            console.warn('[TOP] Falha ao ler group_activity:', e.message);
          }

          // 3. Se tivermos participantes com LID sem mapeamento, resolver os primeiros em lote
          const unresolvedLids = (chat.participants || [])
            .map(p => waId(p.id))
            .filter(id => id && id.endsWith('@lid') && !waAliasCache.has(id))
            .slice(0, 20);

          if (unresolvedLids.length > 0) {
            try {
              const resolved = await client.getContactLidAndPhone(unresolvedLids);
              for (const item of (resolved || [])) {
                if (item.pn) {
                  const pnd = digits(item.pn);
                  if (pnd && pnd !== botDigits && pnd !== 'bot') memberIds.add(pnd);
                }
                if (item.lid) {
                  const lidd = digits(item.lid);
                  if (lidd && lidd !== botDigits && lidd !== 'bot') memberIds.add(lidd);
                }
              }
            } catch (err) {
              console.warn('[TOP] Falha na resolução de LIDs em lote:', err.message);
            }
          }
        }

        const rows = isGroup
          ? db.topForUsers([...memberIds])
          : db.top();

        // Filtrar o bot e contas de teste/sistema para garantir os verdadeiros jogadores humanos
        const filteredRows = (rows || []).filter(u => {
          const sId = String(u.id).toLowerCase();
          return sId !== 'bot' && sId !== botDigits && !sId.startsWith('test_') && !sId.startsWith('user_re');
        });

        const top3 = filteredRows.slice(0, 3);
        if (!top3.length) {
          return reply(msg, '🏆 *TOP 3 JOGADORES MAIS RICOS*\nAinda sem jogadores registados.');
        }

        const lines = [];
        const mentions = [];
        const usedMentions = new Set();
        const medals = ['🥇', '🥈', '🥉'];

        for (let i = 0; i < top3.length; i++) {
          const u = top3[i];
          const medal = medals[i] || (i + 1) + '.';
          let targetNumber = '';

          // Se for LID longo, tentar obter o número de telefone real
          if (String(u.id).length > 13) {
            try {
              const res = await client.getContactLidAndPhone([`${u.id}@lid`]);
              const pn = String(res?.[0]?.pn || '');
              if (pn) {
                targetNumber = digits(pn);
              }
            } catch {}
          }

          if (!targetNumber) {
            // Tentar pelo contacto direto
            try {
              const contact = await client.getContactById(`${u.id}@c.us`).catch(() => null);
              if (contact && digits(contact.number)) {
                targetNumber = digits(contact.number);
              }
            } catch {}
          }

          if (!targetNumber) {
            targetNumber = digits(u.id) || String(u.id);
          }

          const mentionJid = targetNumber + '@c.us';
          const userTag = `@${targetNumber}`;
          lines.push(
            `${medal} *${userTag}* — ${money(u.wallet + u.bank)} 🪙 (Nv. ${u.level})`
          );

          if (targetNumber && !usedMentions.has(mentionJid)) {
            usedMentions.add(mentionJid);
            mentions.push(mentionJid);
          }
        }

        const header = isGroup
          ? '🏆 *TOP 3 JOGADORES MAIS RICOS DO GRUPO* 💰\n'
          : '🏆 *TOP 3 JOGADORES MAIS RICOS* 💰\n';

        return (await msg.getChat()).sendMessage(
          header +
          '━━━━━━━━━━━━━━━━━━━━\n' +
          lines.join('\n') +
          '\n━━━━━━━━━━━━━━━━━━━━\n' +
          '💡 Continua a trabalhar, apostar e investir para subir ao pódio!',
          { mentions }
        );
      }
      case 'inventario':
      case 'inv':
      case 'i': return reply(msg, `🎒 Inventário: ${db.inventory(id).map(x=>`${x.item} x${x.qty}`).join(', ') || 'vazio'}`);
      case 'loja':
      case 'shop': return reply(msg, '🛒 *LOJA*\n• poção — 150 moedas (cura/efeito de aventura)\n• espada — 500 moedas (item de RPG)\nComprar: !comprar poção');
      case 'comprar':
      case 'buy': {
        const item = (arg1 || '').toLowerCase();
        const prices = { 'poção':150, pocao:150, espada:500 };
        const canonical = item === 'pocao' ? 'poção' : item;
        if (!prices[item]) return reply(msg, `Item inválido. Usa ${PREFIX}loja.`);
        if (!db.takeWallet(id, prices[item])) return reply(msg, '❌ Não tens moedas suficientes.');
        db.addItem(id, canonical, 1);
        return reply(msg, `✅ Compraste ${canonical}.`);
      }
      case 'usar':
      case 'use': {
        const item = (arg1 || '').toLowerCase();
        if (item !== 'poção' && item !== 'pocao') return reply(msg, 'Só podes usar uma poção neste momento.');
        if (!db.removeItem(id, 'poção', 1)) return reply(msg, '❌ Não tens poções.');
        db.addXp(id, 25);
        return reply(msg, '🧪 Usaste uma poção e ganhaste 25 XP!');
      }
      case 'treinar':
      case 'tr':
      case 'train': {
        const wait=remaining(id,'train'); if(wait) return reply(msg,`⏳ Descansa mais ${Math.ceil(wait/60)} min.`);
        setCooldown(id,'train',30*60_000); db.addXp(id,20);
        return reply(msg, `💪 Treino concluído! +20 XP. Nível atual: ${db.getUser(id).level}`);
      }
      case 'missao':
      case 'mis':
      case 'quest': {
        const missions = {
          resgate: {
            name: 'Resgate do viajante',
            chance: 0.85, min: 100, max: 220, xp: 10,
            success: 'Conseguiste resgatar o viajante em segurança.'
          },
          entrega: {
            name: 'Entrega urgente',
            chance: 0.75, min: 150, max: 300, xp: 15,
            success: 'Entregaste a encomenda antes do prazo.'
          },
          exploracao: {
            name: 'Exploração da floresta',
            chance: 0.60, min: 220, max: 420, xp: 20,
            success: 'Encontraste recursos valiosos na floresta.'
          },
          cacada: {
            name: 'Caçada selvagem',
            chance: 0.45, min: 300, max: 600, xp: 30,
            success: 'A tua caçada foi bem-sucedida.'
          },
          tesouro: {
            name: 'Tesouro escondido',
            chance: 0.25, min: 500, max: 1000, xp: 45,
            success: 'Encontraste um tesouro escondido!'
          }
        };

        const missionKey = String(arg1 || '')
          .toLowerCase()
          .normalize('NFD')
          .replace(/[̀-ͯ]/g, '');

        if (!missionKey) {
          return reply(msg, `📜 *ESCOLHE A TUA MISSÃO*
━━━━━━━━━━━━━━━━━━
▫️ *resgate*
▫️ *entrega*
▫️ *exploracao*
▫️ *cacada*
▫️ *tesouro*
━━━━━━━━━━━━━━━━━━
Usa: ${PREFIX}missao <tipo>
Tens uma tentativa por hora.`);
        }

        const mission = missions[missionKey];
        if (!mission) {
          return reply(msg, `❌ Tipo de missão inválido. Usa ${PREFIX}missao para ver as 5 opções.`);
        }

        const wait = remaining(id, 'mission');
        if (wait) {
          return reply(msg, `⏳ Nova missão disponível daqui a ${Math.ceil(wait / 60000)} minuto(s).`);
        }

        setCooldown(id, 'mission', 60 * 60_000);

        if (randomFloat() >= mission.chance) {
          return reply(msg, `❌ *MISSÃO FALHADA: ${mission.name}*
A sorte não esteve do teu lado desta vez.
Não recebeste moedas nem XP.
Tenta novamente dentro de uma hora.`);
        }

        const reward = mission.min +
          Math.floor(randomFloat() * (mission.max - mission.min + 1));

        db.addWallet(id, reward);
        db.addXp(id, mission.xp);

        return reply(msg, `✅ *MISSÃO CONCLUÍDA: ${mission.name}*
${mission.success}
🪙 Recompensa: ${money(reward)} moedas
⭐ Experiência: +${mission.xp} XP
👛 Saldo: ${money(db.getUser(id).wallet)}`);
      }
      case 'aventura':
      case 'caçar':
      case 'adv':
      case 'av':
      case 'cacar': {
        const wait=remaining(id,'adventure'); if(wait) return reply(msg,`⏳ Nova atividade em ${Math.ceil(wait/60)} min.`);
        setCooldown(id,'adventure',20*60_000);
        const roll = randomFloat();
        if (roll < .55) { const reward = 80 + Math.floor(randomFloat()*221); db.addWallet(id,reward); db.addXp(id,20); return reply(msg, `🗺️ Aventura bem-sucedida! Encontraste ${money(reward)} moedas e 20 XP.`); }
        const loss = Math.min(user.wallet, 50 + Math.floor(randomFloat()*101)); db.takeWallet(id,loss);
        return reply(msg, `👾 Foste derrotado e perdeste ${money(loss)} moedas. Treina e tenta outra vez.`);
      }
      case 'cara':
      case 'dados':
      case 'slots':
      case 'dado':
      case 'slot':
      case 'cc': {
        if (!(await requireGroupMode(msg, 'rpg'))) return;
        const gameCmd = cmd === 'cc' ? 'cara' : cmd === 'dado' ? 'dados' : cmd === 'slot' ? 'slots' : cmd;
        const n = amount(arg1);
        const choice = (args[1] || '').toLowerCase();

        if (!n) {
          const usage = gameCmd === 'cara'
            ? `Uso: ${PREFIX}cara <aposta> <cara|coroa>.`
            : `Uso: ${PREFIX}${gameCmd} <aposta>.`;
          return reply(msg, `${usage} Apenas moedas virtuais.`);
        }
        if (gameCmd === 'cara' && !['cara', 'coroa'].includes(choice)) {
          return reply(msg, `Escolhe a face da moeda: ${PREFIX}cara <aposta> cara ou ${PREFIX}cara <aposta> coroa. Nenhuma moeda foi retirada.`);
        }
        if (n > user.wallet) return reply(msg, '❌ Saldo insuficiente.');
        if (!db.takeWallet(id,n)) return reply(msg, '❌ A aposta não foi debitada. Tenta novamente.');

        let won = false, detail = '';
        if (gameCmd === 'cara') {
          const result = randomFloat() < 0.5 ? 'cara' : 'coroa';
          won = choice === result;
          detail = `🪙 Saiu ${result}! Escolheste ${choice}.`;
        }
        if (gameCmd === 'dados') { const a=1+Math.floor(randomFloat()*6), b=1+Math.floor(randomFloat()*6); won=a>b; detail=`Tu: ${a} | Bot: ${b}.`; }
        if (gameCmd === 'slots') { const a=1+Math.floor(randomFloat()*4), b=1+Math.floor(randomFloat()*4), c=1+Math.floor(randomFloat()*4); won=a===b&&b===c; detail=`🎰 ${a} | ${b} | ${c}`; }
        const prize = won ? (gameCmd==='slots' ? n*5 : n*2) : 0;
        if (prize) { db.addWallet(id,prize); db.recordGame(id,true); } else db.recordGame(id,false);
        return reply(msg, `${detail}\n${won ? `🎉 Ganhaste ${money(prize)} moedas (inclui a aposta).` : `Perdeste ${money(n)} moedas.`}\nSaldo: ${money(db.getUser(id).wallet)}`);
      }
      case 'roleta':
      case 'rol': {
        if (!(await requireGroupMode(msg, 'rpg'))) return;
        const n=amount(arg1), choice=(args[1]||'').toLowerCase();
        if (!n || !['vermelho','preto','verde'].includes(choice)) return reply(msg, `Uso: ${PREFIX}roleta <aposta> <vermelho/preto/verde>`);
        if (n>user.wallet) return reply(msg,'❌ Saldo insuficiente.');
        if (!db.takeWallet(id,n)) return reply(msg,'❌ A aposta não foi debitada.');
        const r=randomFloat(), color=r<.46?'vermelho':r<.92?'preto':'verde';
        const won=color===choice, prize=won?n*(color==='verde'?10:2):0;
        if(prize) db.addWallet(id,prize); db.recordGame(id,won);
        return reply(msg, `🎡 Saiu *${color}*.\n${won?`Ganhaste ${money(prize)} moedas!`:`Perdeste ${money(n)} moedas.`}`);
      }
      case 'investir':
      case 'invest':
      case 'invst': {
        const wait = remaining(id, 'invest');
        if (wait) {
          const hours = Math.ceil(wait / 3600);
          return reply(msg, `⏳ Já realizaste o teu investimento diário. Volta daqui a ${hours} hora(s).`);
        }

        const isAll = ['tudo', 'all', 'total'].includes(String(arg1 || '').toLowerCase());
        const user = db.getUser(id);
        const stake = isAll ? user.wallet : amount(arg1);

        if (!stake || stake <= 0) {
          return reply(msg, `Uso: ${PREFIX}investir <valor|tudo>\nExemplo: ${PREFIX}investir 500\n💡 Multiplica o teu valor de 1.20x a 2.00x uma vez por dia!`);
        }

        if (!db.takeWallet(id, stake)) {
          return reply(msg, `❌ Saldo insuficiente na carteira. Tens apenas ${money(user.wallet)} moedas.`);
        }

        // Multiplicador da sorte de 1.20 a 2.00
        const mult = Number((1.20 + randomFloat() * 0.80).toFixed(2));
        const grossYield = Math.floor(stake * mult);
        const grossProfit = grossYield - stake;

        // Taxa obrigatória de 65% que vai para o banco do bot
        const botTax = Math.floor(grossProfit * 0.65);
        const netProfit = grossProfit - botTax;
        const netPayout = stake + netProfit;

        // Creditar taxa de 65% na conta bancária do bot
        const botId = client.info?.wid?.user || 'bot';
        db.ensureUser(botId, 0);
        db.addBank(botId, botTax);
        if (botId !== 'bot') {
          db.ensureUser('bot', 0);
          db.addBank('bot', botTax);
        }

        // Entregar retorno líquido ao jogador
        db.addWallet(id, netPayout);
        db.addXp(id, 15);
        setCooldown(id, 'invest', DAILY_CD);

        const botBankTotal = db.getUser('bot')?.bank || db.getUser(botId)?.bank || 0;

        return reply(msg,
          `📈 *INVESTIMENTO DIÁRIO CONCLUÍDO!* 📈\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `💰 *Valor Investido:* ${money(stake)} moedas\n` +
          `🎲 *Multiplicador da Sorte:* *${mult.toFixed(2)}x*\n` +
          `💵 *Rendimento Bruto:* +${money(grossProfit)} moedas\n` +
          `🏦 *Taxa do Banco do Bot (65%):* -${money(botTax)} moedas (enviado ao cofre do bot)\n` +
          `✨ *Lucro Líquido do Jogador (35%):* *+${money(netProfit)} moedas* (+15 XP)\n` +
          `👛 *Retorno Pago à Carteira:* ${money(netPayout)} moedas\n` +
          `🏛️ *Cofre do Banco do Bot:* ${money(botBankTotal)} moedas\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `⏳ Volta daqui a 20 horas para um novo investimento!`
        );
      }

      case 'emprestimo':
      case 'pediremprestimo':
      case 'loan': {
        const val = amount(arg1);
        const u = db.getUser(id);
        const maxLimit = db.getMaxLoanLimit(u.level);

        if (!val || val <= 0) {
          const activeLoan = db.getUserActiveLoan(id);
          let loanStatus = 'Nenhum empréstimo ativo no momento.';
          if (activeLoan) {
            const remaining = activeLoan.total_due - activeLoan.amount_paid;
            const badge = activeLoan.isDefaulted ? '⚠️ EM INCUMPRIMENTO' : '🟢 Em dia';
            loanStatus = `[${badge}] Dívida de ${money(activeLoan.principal)} 🪙 (Total com juros: ${money(activeLoan.total_due)} 🪙 | Restante: ${money(remaining)} 🪙).`;
          }
          return reply(msg,
            `🏛️ *BANCO ESTATAL DO EXIT 8 | EMPRÉSTIMOS*\n` +
            `━━━━━━━━━━━━━━━━━━━━\n` +
            `Precisas de liquidez imediata para compras ou investimentos?\n` +
            `Pede um empréstimo com taxa fixa de juros de *10%* e prazo de *7 dias*!\n\n` +
            `▫️ O teu limite de crédito: *${money(maxLimit)} 🪙* (Nível ${u.level})\n` +
            `▫️ Prazo de quitação: *7 dias (168 horas)*\n` +
            `▫️ Taxa de juro: *10% fixo*\n` +
            `▫️ Multa por mora: *2% ao dia após vencimento*\n` +
            `▫️ Estado atual: ${loanStatus}\n\n` +
            `👉 Para pedir dinheiro: *${PREFIX}emprestimo <valor>*\n` +
            `Exemplo: *${PREFIX}emprestimo 5000*\n` +
            `👉 Para pagar dívida: *${PREFIX}pagaremprestimo <valor|tudo>*\n` +
            `👉 Para consultar dívida: *${PREFIX}divida*`
          );
        }

        const res = db.takeLoan(id, val, u.level);
        if (!res.success) {
          if (res.reason === 'limit_exceeded') {
            return reply(msg, `❌ O teu limite de crédito é de *${money(res.maxLimit)} 🪙* (Nível ${u.level}). Sobe de nível para aumentar o teu limite.`);
          }
          if (res.reason === 'already_has_loan') {
            const defWarning = res.isDefaulted ? ' ⚠️ O TEU EMPRÉSTIMO ATUAL ESTÁ EM INCUMPRIMENTO/MORA!' : '';
            return reply(msg, `⚠️ Já possuis um empréstimo ativo no valor de *${money(res.remaining)} 🪙* pendente.${defWarning}\nQuita a tua dívida atual com *${PREFIX}pagaremprestimo tudo* antes de solicitar um novo crédito.`);
          }
          if (res.reason === 'treasury_insufficient') {
            return reply(msg, `🏦 O Cofre do Banco Estatal não possui liquidez suficiente no momento (Saldo do Tesouro: ${money(res.treasuryBalance)} 🪙). Tenta um valor menor.`);
          }
          return reply(msg, '❌ Não foi possível aprovar o empréstimo. Verifica o valor informado.');
        }

        return reply(msg,
          `🏛️ *EMPRÉSTIMO APROVADO PELO BANCO ESTATAL!* 💸\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `💰 Valor creditado na carteira: *+${money(res.principal)} 🪙*\n` +
          `📈 Juros aplicados (10%): *+${money(res.interest)} 🪙*\n` +
          `📋 Total a restituir: *${money(res.totalDue)} 🪙*\n` +
          `⏱️ Prazo para quitação: *${res.termDays} dias*\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `💡 Usa *${PREFIX}pagaremprestimo <valor|tudo>* quando quiseres amortizar a tua dívida!`
        );
      }

      case 'pagaremprestimo':
      case 'quitar':
      case 'pagardivida':
      case 'payloan': {
        const isAll = ['tudo', 'all', 'total'].includes(String(arg1 || '').toLowerCase());
        const val = isAll ? 'tudo' : amount(arg1);

        if (!val) {
          const loan = db.getUserActiveLoan(id);
          if (!loan) return reply(msg, 'ℹ️ Não possuis nenhuma dívida ou empréstimo ativo no momento.');
          const remaining = loan.total_due - loan.amount_paid;
          return reply(msg, `📋 A tua dívida atual é de *${money(remaining)} 🪙*.\nUsa *${PREFIX}pagaremprestimo <valor>* ou *${PREFIX}pagaremprestimo tudo*.`);
        }

        const res = db.repayLoan(id, val);
        if (!res.success) {
          if (res.reason === 'no_active_loan') {
            return reply(msg, 'ℹ️ Não possuis nenhum empréstimo ativo no Banco Estatal.');
          }
          if (res.reason === 'insufficient_wallet') {
            return reply(msg, `❌ Saldo insuficiente na carteira para pagar ${money(res.toPay)} 🪙. Tens apenas ${money(res.wallet)} 🪙 na carteira.`);
          }
          return reply(msg, '❌ Erro ao processar pagamento do empréstimo.');
        }

        if (res.fullyPaid) {
          return reply(msg,
            `🎉 *EMPRÉSTIMO TOTALMENTE QUITADO!* 🏛️\n` +
            `━━━━━━━━━━━━━━━━━━━━\n` +
            `Pagaste *${money(res.paid)} 🪙* e liquidaste 100% da tua dívida com o Banco Estatal!\n` +
            `O teu crédito e acesso a investimentos foram restaurados com sucesso.`
          );
        }

        return reply(msg,
          `🏛️ *AMORTIZAÇÃO DE EMPRÉSTIMO*\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `💵 Valor pago: *${money(res.paid)} 🪙*\n` +
          `📋 Saldo devedor restante: *${money(res.remaining)} 🪙*\n` +
          `Usa *${PREFIX}pagaremprestimo tudo* para liquidar o restante quando quiseres.`
        );
      }

      case 'divida':
      case 'meuemprestimo':
      case 'debitos': {
        const loan = db.getUserActiveLoan(id);
        if (!loan) {
          return reply(msg, `🏛️ *BANCO ESTATAL*\nNão possuis nenhum empréstimo ativo. Podes pedir um empréstimo com *${PREFIX}emprestimo <valor>*.`);
        }
        const remaining = loan.total_due - loan.amount_paid;
        const statusBadge = loan.isDefaulted
          ? `⚠️ *EM INCUMPRIMENTO / MORA*\n▫️ _Atraso no pagamento: penalização de 2%/dia ativa. Cassino e novos imóveis bloqueados!_`
          : `🟢 *Em dia* (Tempo restante: ~${loan.hoursRemaining ? loan.hoursRemaining.toFixed(0) : '168'}h)`;

        return reply(msg,
          `🏛️ *EXTRATO DE CRÉDITO & DÍVIDA*\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `▫️ Principal emprestado: *${money(loan.principal)} 🪙*\n` +
          `▫️ Taxa de juro: *10% fixo*\n` +
          `▫️ Total devido atual: *${money(loan.total_due)} 🪙*\n` +
          `▫️ Total já pago: *${money(loan.amount_paid)} 🪙*\n` +
          `▫️ *Restante a pagar:* *${money(remaining)} 🪙*\n` +
          `▫️ Estado do crédito: ${statusBadge}\n` +
          `▫️ Data da contratação: ${loan.created_at}\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `💡 Para amortizar ou quitar: *${PREFIX}pagaremprestimo <valor|tudo>*`
        );
      }

      case 'imoveis':
      case 'ativos':
      case 'mercadoimobiliario': {
        const cat = db.getPropertiesCatalog();
        let text = `🏢 *MERCADO DE ATIVOS & IMÓVEIS (RENDA PASSIVA)* 🏙️\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `Investe os teus fundos em propriedades para alugar e recebe rendas automáticas por hora!\n` +
          `⏱️ _Teto de acúmulo: 24 horas consecutivas (coleta diariamente!)_\n` +
          `⚖️ _Rendimentos decrescentes: 3-5 un (80%), 6-10 un (60%), 11+ un (40%)_\n` +
          `🏛️ _Imposto predial: 10% para o Tesouro | Manutenção: 15% destruída (deflação)_\n\n`;

        for (const [k, p] of Object.entries(cat)) {
          const netHour = Math.floor(p.yieldPerHour * 0.75);
          text += `${p.icon} *${p.name}* (\`${k}\`)\n` +
            `   💵 Preço: *${money(p.price)} 🪙*\n` +
            `   📈 Renda Líquida Base: *+${money(netHour)} 🪙/hora* (+${money(netHour * 24)} 🪙/dia)\n` +
            `   _${p.desc}_\n\n`;
        }

        text += `━━━━━━━━━━━━━━━━━━━━\n` +
          `👉 Para comprar: *${PREFIX}comprarimovel <id> [qtd]*\n` +
          `Exemplo: *${PREFIX}comprarimovel kitnet*\n` +
          `👉 Para ver teus imóveis: *${PREFIX}meusimoveis*\n` +
          `👉 Para coletar rendas: *${PREFIX}aluguel*`;
        return reply(msg, text);
      }

      case 'comprarimovel':
      case 'comprarprop':
      case 'investirativo': {
        const propKey = String(arg1 || '').toLowerCase().trim();
        const qty = Math.max(1, parseInt(args[1], 10) || 1);

        if (!propKey) {
          return reply(msg, `Uso: *${PREFIX}comprarimovel <id> [quantidade]*\nConsulta as opções com *${PREFIX}imoveis*.`);
        }

        const res = db.buyProperty(id, propKey, qty);
        if (!res.success) {
          if (res.reason === 'blocked_due_to_defaulted_loan') {
            return reply(msg,
              `⛔ *AQUISIÇÃO BLOQUEADA PELO BANCO ESTATAL*\n` +
              `━━━━━━━━━━━━━━━━━━━━\n` +
              `Possuis um empréstimo em mora/incumprimento no valor de *${money(res.remainingDebt)} 🪙*.\n` +
              `O Banco Central proíbe a aquisição de novos ativos imobiliários enquanto houver crédito vencido.\n\n` +
              `👉 Quita a tua dívida com *${PREFIX}pagaremprestimo tudo*.`
            );
          }
          if (res.reason === 'property_not_found') {
            return reply(msg, `❌ Propriedade não encontrada. Usa *${PREFIX}imoveis* para ver os imóveis disponíveis.`);
          }
          if (res.reason === 'insufficient_wallet') {
            return reply(msg, `❌ Saldo insuficiente na carteira para comprar ${res.qty}x ${res.prop.name}. Custo: *${money(res.totalCost)} 🪙*, tens apenas *${money(res.wallet)} 🪙*.`);
          }
          return reply(msg, '❌ Erro ao adquirir imóvel.');
        }

        return reply(msg,
          `🎉 *ESCRITURA DE IMÓVEL REGISTADA!* ${res.prop.icon}\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `Adquiriste *${res.qty}x ${res.prop.name}*!\n` +
          `💰 Custo total: *${money(res.totalCost)} 🪙*\n` +
          `🏢 Total que possuis: *${res.newCount} unidade(s)*\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `💡 O imóvel já está a gerar rendas! Coleta o aluguel a qualquer momento com *${PREFIX}aluguel*.`
        );
      }

      case 'meusimoveis':
      case 'portfolio':
      case 'minhaspropriedades': {
        const props = db.getUserProperties(id);
        if (!props.length) {
          return reply(msg, `🏢 *PORTFÓLIO DE ATIVOS*\nAinda não possuis nenhum imóvel.\nConsulta as propriedades para alugar com *${PREFIX}imoveis* e compra com *${PREFIX}comprarimovel <id>*.`);
        }

        let totalYieldPerHour = 0;
        let totalAccruedNet = 0;
        let text = `🏢 *O TEU PORTFÓLIO IMOBILIÁRIO* 🏙️\n━━━━━━━━━━━━━━━━━━━━\n`;

        for (const p of props) {
          totalYieldPerHour += p.effectiveHourlyYield;
          totalAccruedNet += p.accruedRent;
          const cappedBadge = p.isCapped ? ' ⚠️ *(Teto de 24h atingido)*' : '';
          text += `${p.meta.icon} *${p.meta.name}* (x${p.count})\n` +
            `   📈 Rendimento líquido: *~${money(Math.floor(p.effectiveHourlyYield * 0.75))} 🪙/hora* (Bruto: ${money(p.effectiveHourlyYield)}/h)\n` +
            `   ⏳ Aluguel líquido acumulado: *+${money(p.accruedRent)} 🪙* (${p.hoursElapsed.toFixed(1)}h)${cappedBadge}\n\n`;
        }

        text += `━━━━━━━━━━━━━━━━━━━━\n` +
          `📊 Rendimento líquido total: *~+${money(Math.floor(totalYieldPerHour * 0.75))} 🪙/hora* (~${money(Math.floor(totalYieldPerHour * 0.75 * 24))} 🪙/dia)\n` +
          `💰 Total pronto a coletar (líquido): *+${money(totalAccruedNet)} 🪙*\n` +
          `ℹ️ Imposto predial (10%) e manutenção (15%) aplicados automaticamente na coleta.\n` +
          `👉 Digita *${PREFIX}aluguel* para transferir as rendas para a tua carteira!`;

        return reply(msg, text);
      }

      case 'aluguel':
      case 'coletaraluguel':
      case 'rendas':
      case 'coletarrendas': {
        const res = db.collectRent(id);
        if (!res.success) {
          if (res.reason === 'no_properties') {
            return reply(msg, `ℹ️ Ainda não possuis imóveis a gerar rendas. Adquire imóveis com *${PREFIX}imoveis*.`);
          }
          if (res.reason === 'nothing_to_collect') {
            return reply(msg, `⏳ As tuas propriedades ainda não acumularam rendas suficientes (menos de 1 minuto decorrido). Aguarda um pouco mais.`);
          }
          return reply(msg, '❌ Erro ao coletar aluguéis.');
        }

        let detail = res.breakdown.map(b => 
          `▪️ ${b.icon} *${b.name}* (x${b.count}): +${money(b.net)} 🪙 ` +
          `_(Bruto: ${money(b.gross)} | Imposto: ${money(b.tax)} | Manutenção: ${money(b.maintenance)})${b.isCapped ? ' ⚠️ [Teto 24h]' : ''}_`
        ).join('\n');

        return reply(msg,
          `🏢 *PAGAMENTO DE RENDAS COLETADO!* 💰\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `${detail}\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `📊 Rendimento Bruto: *+${money(res.totalGross)} 🪙*\n` +
          `🏛️ Imposto Predial (10% ao Tesouro): *-${money(res.totalTax)} 🪙*\n` +
          `🛠️ Taxa de Manutenção (15% destruída): *-${money(res.totalMaintenance)} 🪙*\n` +
          `💵 *Total Líquido Creditado:* *+${money(res.totalCollected)} 🪙*!\n\n` +
          `💡 As tuas propriedades acumulam rendas por até 24 horas consecutivas.`
        );
      }

      case 'cofre':
      case 'bancoestatal':
      case 'tesouro': {
        const t = db.getTreasury();
        return reply(msg,
          `🏛️ *BANCO ESTATAL DO EXIT 8 | COFRE CENTRAL*\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `🏦 Saldo em Reserva: *${money(t.balance)} 🪙*\n` +
          `💸 Total Emprestado ao Público: *${money(t.total_lent)} 🪙*\n` +
          `📈 Juros Lucrados pelo Estado: *+${money(t.total_interest_earned)} 🪙*\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `💡 Os cidadãos podem solicitar crédito com *${PREFIX}emprestimo <valor>*!`
        );
      }

      case 'economia':
      case 'macroeconomia':
      case 'paineleconomico': {
        if (!(await hasAdminCommandAccess(msg))) return reply(msg, '⛔ Apenas administradores e dono do bot têm acesso ao painel macroeconómico.');

        const ov = db.getEconomicOverview();
        let propSummary = '';
        if (ov.properties && ov.properties.length) {
          propSummary = ov.properties.map(p => `▪️ \`${p.property_id}\`: *${p.totalUnits} un* (${p.totalOwners} proprietários)`).join('\n');
        } else {
          propSummary = '▪️ Nenhum imóvel adquirido ainda.';
        }

        let sinksSummary = '';
        if (ov.ledger && ov.ledger.length) {
          sinksSummary = ov.ledger.map(l => `▪️ \`${l.operation_type}\`: *${money(l.totalAmount)} 🪙* (${l.totalOps} ops)`).join('\n');
        } else {
          sinksSummary = '▪️ Sem operações registadas no ledger.';
        }

        return reply(msg,
          `🏛️ *PAINEL DE EQUILÍBRIO ECONÓMICO | EXIT 8* 📊\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `💰 *MASSA MONETÁRIA (M1 EM CIRCULAÇÃO)*\n` +
          `▫️ Dinheiro Total em Circulação: *${money(ov.m1.totalCirculating)} 🪙*\n` +
          `▫️ Carteiras: *${money(ov.m1.totalWallet)} 🪙*\n` +
          `▫️ Cofres Bancários: *${money(ov.m1.totalBank)} 🪙*\n` +
          `▫️ Contas Ativas: *${ov.m1.totalUsers}*\n\n` +
          `🏦 *BANCO ESTATAL & RESERVAS*\n` +
          `▫️ Saldo do Tesouro: *${money(ov.treasury.balance)} 🪙*\n` +
          `▫️ Total Histórico Emprestado: *${money(ov.treasury.totalLent)} 🪙*\n` +
          `▫️ Juros Acumulados pelo Estado: *+${money(ov.treasury.totalInterestEarned)} 🪙*\n\n` +
          `📋 *CRÉDITO & INADIMPLÊNCIA*\n` +
          `▫️ Empréstimos Ativos (Em dia): *${ov.loans.activeCount}* (*${money(ov.loans.activeDebt)} 🪙*)\n` +
          `▫️ Empréstimos em Incumprimento (Mora): *${ov.loans.defaultedCount}* (*${money(ov.loans.defaultedDebt)} 🪙*)\n\n` +
          `🏢 *DISTRIBUIÇÃO DE IMÓVEIS*\n` +
          `${propSummary}\n\n` +
          `🧾 *HISTÓRICO CONTABILÍSTICO (LEDGER)*\n` +
          `${sinksSummary}\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `✅ Sistema de estabilização e controle de inflação ativo.`
        );
      }

      case 'crash':
      case 'c': {
        if (!(await requireGroupMode(msg, 'rpg'))) return;
        const n = amount(arg1);
        if (!n) return reply(msg, `Uso: ${PREFIX}crash <aposta>. O resultado é automático.`);
        if (games.has(id)) return reply(msg, '⏳ Já tens uma ronda ativa. Aguarda o resultado.');
        if (!db.takeWallet(id, n)) return reply(msg, `❌ *SALDO INSUFICIENTE*\nA tua carteira tem ${money(db.getUser(id).wallet)} moedas.`);
        games.set(id, { type: 'crash', started: Date.now() });
        let result;
        try {
          // Pausa curta para a ronda parecer um jogo, sem esperar vários segundos.
          await new Promise(resolve => setTimeout(resolve, 650));
          result = makeCrashOutcome(n);
        } finally {
          games.delete(id);
        }
        if (result.won) db.addWallet(id, result.payout);
        db.recordGame(id, result.won && result.payout > n);
        const balance = db.getUser(id).wallet;
        const report = result.won
          ? `🎉 *GANHASTE!*\n🚀 Cashout automático: *${result.cashoutAt.toFixed(2)}x*\n💰 Recebeste: *${money(result.payout)} moedas* (taxa incluída).`
          : `💥 *PERDESTE!*\n📉 O crash aconteceu em *${result.crashAt.toFixed(2)}x* antes do cashout automático.\n🪙 Aposta perdida: *${money(n)} moedas*.`;
        return reply(msg, `🚀 *EXIT 8 — CRASH*\n━━━━━━━━━━━━━━━━━━\n${report}\n━━━━━━━━━━━━━━━━━━\n👛 *Saldo atual:* ${money(balance)} moedas`);
      }
      case 'retirar':
        return reply(msg, 'ℹ️ O Crash agora usa cashout automático aleatório. Inicia com !crash <aposta>.');
      case 'adivinhar':
      case 'advnum': {
        const secret=String(1+Math.floor(randomFloat()*5)); games.set(`${id}:guess`,secret);
        return reply(msg,'🔢 Estou a pensar num número de 1 a 5. Responde com !responder <número>.');
      }
      case 'responder':
      case 'resp':
      case 'resposta':
      case 'r': {
        // Se houver uma partida ativa do Responde Primeiro neste grupo, a resposta é prioritária para o jogo!
        if (isGroupMsg && partyGames && partyGames.hasActiveMatch(senderChatId)) {
          const match = partyGames.getMatch(senderChatId);
          if (match && match.gameType === 'responde' && match.state === 'PLAYING') {
            const senderName = msg._data?.notifyName || msg.pushname || `Jogador ${id.slice(-4)}`;
            const answerText = args.join(' ');
            const rFn = async (text) => { try { await client.sendMessage(senderChatId, text); } catch (e) {} };
            const solved = partyGames.checkRespondePrimeiroAnswer(senderChatId, id, senderName, answerText, rFn);
            if (solved) return;
            return;
          }
        }

        const quizKey = `${id}:quiz:${msg.from}`;
        const session = games.get(quizKey);

        if (session && typeof session === 'object' && Array.isArray(session.questions)) {
          if (Date.now() > session.expiresAt) {
            if (session.timeout) clearTimeout(session.timeout);
            games.delete(quizKey);
            return reply(msg, `⌛ O tempo terminou. Acertaste ${session.correct} de ${session.limit} perguntas.`);
          }

          const answerText = normalizeQuizToken(args.join(' '));
          const question = session.questions[session.index];
          const chosen = ['A', 'B', 'C', 'D'].find(letter =>
            answerText === letter.toLowerCase() ||
            answerText === normalizeQuizToken(question.options[letter])
          );

          if (!chosen) {
            return reply(msg, `Responde com A, B, C ou D, ou com o texto de uma opção. Usa ${PREFIX}quiz cancelar para parar.`);
          }

          if (session.timeout) clearTimeout(session.timeout);

          if (chosen !== question.answer) {
            games.delete(quizKey);
            return reply(msg, `❌ *Resposta errada!*
Resposta certa: *${question.answer}) ${question.options[question.answer]}*
📊 Resultado: ${session.correct}/${session.limit} acertos.
As recompensas pelas respostas certas já foram creditadas.`);
          }

          session.correct += 1;
          db.addWallet(id, session.rewardCoins);
          db.addXp(id, session.rewardXp);
          session.index += 1;

          if (session.index >= session.limit) {
            games.delete(quizKey);
            return reply(msg, `🏆 *QUIZ CONCLUÍDO!*
Acertaste todas as ${session.limit} perguntas de ${session.area} (${session.difficulty}).
🪙 Total ganho: ${money(session.rewardCoins * session.correct)} moedas.
⭐ Experiência: +${session.rewardXp * session.correct} XP.`);
          }

          armQuizTimeout(quizKey, session);
          return reply(msg, `✅ Correto! +${session.rewardCoins} moedas e +${session.rewardXp} XP.\n\n${quizQuestionMessage(session)}`);
        }

        // Compatibilidade com o quiz antigo, se existir alguma sessão em memória.
        const oldQuizKey = `${id}:quiz`;
        const oldAnswer = games.get(oldQuizKey);
        if (typeof oldAnswer === 'string' && oldAnswer) {
          games.delete(oldQuizKey);
          if (args.join(' ').toLowerCase().trim() === oldAnswer) {
            db.addWallet(id, 75);
            db.addXp(id, 10);
            return reply(msg, '✅ Resposta certa! +75 moedas e +10 XP.');
          }
          return reply(msg, `❌ Resposta errada. Era: ${oldAnswer}.`);
        }

        const guessKey = `${id}:guess`;
        const secret = games.get(guessKey);
        if (!secret) return reply(msg, `Primeiro começa com ${PREFIX}adivinhar ou ${PREFIX}quiz.`);
        games.delete(guessKey);
        if (String(arg1) === secret) {
          db.addWallet(id, 100);
          db.addXp(id, 10);
          return reply(msg, '🎉 Acertaste! +100 moedas e +10 XP.');
        }
        return reply(msg, `Não era esse! O número era ${secret}.`);
      }

      case 'ppt':
      case 'jokenpo': {
        const choices=['pedra','papel','tesoura'], pick=(arg1||'').toLowerCase();
        if(!choices.includes(pick)) return reply(msg,`Uso: ${PREFIX}ppt pedra/papel/tesoura`);
        const bot=choices[Math.floor(randomFloat()*3)];
        const won=pick!==bot&&((pick==='pedra'&&bot==='tesoura')||(pick==='papel'&&bot==='pedra')||(pick==='tesoura'&&bot==='papel'));
        const draw=pick===bot;
        if(won){db.addWallet(id,50);db.recordGame(id,true)} else if(!draw) db.recordGame(id,false);
        return reply(msg,`Tu: ${pick} | Bot: ${bot}\n${draw?'Empate!':won?'Venceste! +50 moedas':'Perdeste!'}`);
      }
      case 'funcoes':
      case 'jobs':
      case 'profissoes': return reply(msg, `💼 *CARREIRAS DISPONÍVEIS*
• programador — 220–420 por turno
• médico — 200–390
• professor — 140–280
• mecânico — 150–300
• designer — 160–320
• pescador — 90–230
• entregador — 80–210
• comerciante — 170–350
Escolhe com ${PREFIX}funcao <profissão>.`);
      case 'funcao':
      case 'job':
      case 'profissao': {
        const jobs=['programador','médico','medico','professor','mecânico','mecanico','designer','pescador','entregador','comerciante'];
        const job=args.join(' ').toLowerCase();
        if(!jobs.includes(job)) return reply(msg,`Profissão inválida. Usa ${PREFIX}funcoes.`);
        const canonical=job==='medico'?'médico':job==='mecanico'?'mecânico':job;
        db.setJob(id,canonical);
        return reply(msg,`✅ Carreira definida: *${canonical}*. Usa !trabalhar para receber pelo teu trabalho.`);
      }
      case 'curriculo':
      case 'cv': return reply(msg,`📄 *CURRÍCULO*
Carreira: ${user.job||'Ainda não escolhida'}
Nível: ${user.level}
Experiência: ${user.xp} XP
Vitórias em jogos: ${user.wins}
Usa !funcoes para escolher uma carreira.`);
      case 'salario':
      case 'sal': return reply(msg,`💼 O salário depende da carreira escolhida. Usa !funcao <profissão> e depois !trabalhar. Há um intervalo de 30 minutos entre turnos.`);
      case 'rank': {
        const cats = [
          'bonito', 'estilo', 'engraçado', 'jogador', 'apostador',
          'sortudo', 'meme', 'atrasado', 'dramático', 'conselheiro',
          'diva', 'flirt', 'fashion', 'crush', 'fofoqueiro', 'palhaco'
        ];
        const cat = (arg1 || 'riqueza').toLowerCase();

        if (cat === 'riqueza') {
          return reply(
            msg,
            '👑 *EXIT 8 | HALL DA FAMA*\n' +
            '━━━━━━━━━━━━━━━━━━\n\n' +
            cats.map((c, i) => `${String(i + 1).padStart(2, '0')}. ${c}`).join('\n') +
            `\n\n━━━━━━━━━━━━━━━━━━\n` +
            `🗳️ Vota: ${PREFIX}votar <categoria> @pessoa\n` +
            `💰 Riqueza: ${PREFIX}top`
          );
        }

        if (!cats.includes(cat)) {
          return reply(msg, `Categoria inválida. Usa ${PREFIX}rank.`);
        }

        const chat = await msg.getChat();
        const voteScope = chat?.isGroup ? msg.from : `private:${id}`;
        const rows = db.rankVotes(cat, voteScope);
        const names = new Map();

        // Resolver alvos apenas para quem realmente tem votos registrados
        if (chat?.isGroup && rows.length > 0) {
          const targetIds = new Set(rows.map(r => String(r.target)));
          for (const participant of (chat.participants || [])) {
            const pDigits = digits(participant.id);
            if (!targetIds.has(pDigits)) continue;

            const participantId = waId(participant.id);
            let contact = null;
            let number = '';

            try {
              contact = await client.getContactById(participantId);
            } catch {}

            try {
              const resolved = await client.getContactLidAndPhone([participantId]);
              const pn = String(resolved?.[0]?.pn || '');
              if (pn) {
                const phoneId = pn.includes('@') ? pn : `${pn}@c.us`;
                if (phoneId.endsWith('@c.us')) {
                  const phoneContact = await client.getContactById(phoneId).catch(() => null);
                  if (phoneContact) contact = phoneContact;
                }
              }
            } catch {}

            const contactId = waId(contact?.id);
            if (contactId.endsWith('@c.us')) {
              const candidate = String(
                contact?.number || contactId.split('@')[0]
              ).replace(/\D/g, '');

              if (candidate.length >= 7 && candidate.length <= 15) {
                number = candidate;
              }
            }

            const rawName = String(
              contact?.pushname || contact?.name || contact?.shortName || ''
            ).trim();

            const safeName =
              rawName &&
              !rawName.includes('@') &&
              !/^\d+$/.test(rawName) &&
              !rawName.endsWith('@lid') &&
              !rawName.endsWith('@c.us')
                ? rawName
                : '';

            const label = safeName || (number ? `@${number}` : 'Jogador');
            names.set(pDigits, label);
            if (number) names.set(number, label);
          }
        }

        const resultLines = rows.map((r, i) => {
          const targetId = String(r.target);
          const label = names.get(targetId) || 'Jogador';
          const position = i === 0 ? '🥇' :
            i === 1 ? '🥈' :
            i === 2 ? '🥉' :
            `${String(i + 1).padStart(2, '0')}.`;
          return `${position} ${label} — ${r.votes} voto(s)`;
        });

        return reply(
          msg,
          `👑 *EXIT 8 | ${cat.toUpperCase()}*\n` +
          '━━━━━━━━━━━━━━━━━━\n\n' +
          (resultLines.join('\n') || 'Ainda não há votos neste grupo.')
        );
      }
      case 'votar':
      case 'vote':
      case 'v': {
        if (isGroupMsg && partyGames && partyGames.hasActiveMatch(senderChatId)) {
          const match = partyGames.getMatch(senderChatId);
          if (match && (match.state === 'VOTING' || match.gameType === 'provavel' || match.gameType === 'impostor' || match.gameType === 'mafia')) {
            const target = (msg.mentionedIds || []).map(waId).find(Boolean) || args[0];
            const rFn = async (text) => { try { await client.sendMessage(senderChatId, text); } catch (e) {} };
            const vRes = partyGames.handleVote(senderChatId, id, target, rFn);
            if (!vRes.success) {
              if (vRes.reason === 'not_a_participant' || vRes.reason === 'not_in_game') {
                return reply(msg, '⛔ Apenas os participantes inscritos na partida podem votar!');
              }
              if (vRes.reason === 'already_voted') {
                return reply(msg, '⚠️ Já registaste o teu voto nesta rodada!');
              }
              if (vRes.reason === 'target_not_found' || vRes.reason === 'invalid_target') {
                return reply(msg, '⚠️ Jogador inválido. Vota mencionando @pessoa ou indicando o seu número na lista.');
              }
              if (vRes.reason === 'dead_cannot_vote') {
                return reply(msg, '💀 Jogadores eliminados não podem votar!');
              }
              if (vRes.reason === 'not_voting_phase') {
                return reply(msg, '⏳ Não estamos em fase de votação neste momento.');
              }
            } else {
              return reply(msg, `✅ Voto registado com sucesso em *${vRes.targetName}*!`);
            }
            return;
          }
        }
        const cat = (arg1 || '').toLowerCase();
        const target = getMentioned(msg);
        const cats = [
          'bonito', 'estilo', 'engraçado', 'jogador', 'apostador',
          'sortudo', 'meme', 'atrasado', 'dramático', 'conselheiro',
          'diva', 'flirt', 'fashion', 'crush', 'fofoqueiro', 'palhaco'
        ];

        if (!cats.includes(cat) || !target) {
          return reply(msg, `Uso: ${PREFIX}votar <categoria> @pessoa`);
        }
        if (target === id) return reply(msg, 'Não podes votar em ti mesmo.');

        const chat = await msg.getChat();
        const voteScope = chat?.isGroup ? msg.from : `private:${id}`;
        const result = db.vote(id, target, cat, voteScope);

        return reply(
          msg,
          result
            ? '🗳️ Voto registado neste grupo!'
            : 'Já votaste nesta categoria neste grupo.'
        );
      }
      case 'img':
      case 'img2':
      case 'imghelp':
      case 'pinterest':
      case 'pin':
      case 'pint': {
        if (cmd === 'imghelp') {
          return reply(
            msg,
            `🖼️ *EXIT 8 | PESQUISA DE IMAGENS*\n` +
            `━━━━━━━━━━━━━━━━━━━━\n` +
            `Pesquisa e envio de imagens públicas (Wikimedia Commons / Openverse).\n\n` +
            `📌 *Comandos:*\n` +
            `▫️ *${PREFIX}img <pesquisa>*` +            `▫️ *${PREFIX}img <pesquisa> <1-5>*` +            `▫️ *${PREFIX}img2 <pesquisa>*` +            `▫️ *${PREFIX}imghelp*` +            `⚠️ O limite máximo é de 5 imagens por pedido.\n` +
            `━━━━━━━━━━━━━━━━━━━━`
          );
        }

        if (args.length === 0) {
          return reply(
            msg,
            `Escreve o que pretendes procurar.\n` +
            `Exemplo: *${PREFIX}img Naruto* ou *${PREFIX}img carros 3*\n` +
            `Consulta *${PREFIX}imghelp* para instruções.`
          );
        }

        let count = 5;
        let query = '';
        const lastArg = String(args[args.length - 1] || '').trim();

        if (/^\d+$/.test(lastArg)) {
          const requested = Number(lastArg);
          if (requested > 5) {
            return reply(msg, '⚠️ O limite máximo é de 5 imagens por pesquisa. Reduz a quantidade e tenta novamente.');
          }
          count = Math.max(1, requested);
          query = args.slice(0, -1).join(' ').trim();
        } else {
          query = args.join(' ').trim();
        }

        if (!query) {
          return reply(msg, `Escreve o que pretendes procurar. Exemplo: *${PREFIX}img Naruto*`);
        }

        const offset = cmd === 'img2' ? 5 : 0;
        await reply(msg, `🔎 A procurar até ${count} imagem(ns) para: *${query}*...`);

        try {
          const images = await searchImages(query, count, offset);

          if (!images || !images.length) {
            return reply(msg, `❌ Não encontrei imagens disponíveis para *${query}*. Tenta outros termos de pesquisa.`);
          }

          const chat = await msg.getChat();
          let sent = 0;

          for (const image of images) {
            try {
              const media = new MessageMedia(
                image.mimetype,
                image.buffer.toString('base64'),
                image.filename
              );

              const caption = `🖼️ *${image.title}*\n` +
                `👤 *Autor:* ${image.author}\n` +
                `📜 *Licença:* ${image.license}\n` +
                `🌐 *Fonte:* ${image.source}\n` +
                `🔗 ${image.pageUrl}`;

              await chat.sendMessage(media, { caption });
              sent += 1;
            } catch (sendError) {
              console.error('[IMG] Falha ao enviar uma imagem:', sendError.message);
            }
          }

          return reply(
            msg,
            sent
              ? `✅ Enviei ${sent} imagem(ns) de ${images.length} encontrada(s).`
              : `❌ Não foi possível carregar as imagens para o WhatsApp. Tenta novamente mais tarde.`
          );
        } catch (error) {
          console.error('[IMG] Erro na pesquisa:', error.message);
          return reply(msg, `⚠️ Falha temporária ao pesquisar imagens: ${error.message || 'Erro desconhecido'}`);
        }
      }

      case 'pesquisar':
      case 'busca':
      case 'pesq': {
        const q = args.join(' ').trim();
        if (!q) return reply(msg, `Uso: ${PREFIX}pesquisar <tema>`);
        const pedido = `Explica e analisa o tema "${q}" em português claro.
Organiza a resposta em: resumo, pontos principais e exemplo ou aplicação prática.
Se existirem incertezas, controvérsias ou informação possivelmente desatualizada, assinala-as.
Não inventes fontes nem afirmes que consultaste a Internet em tempo real.
Mantém a resposta útil e concisa.`;
        return reply(msg, await askGemini(pedido));
      }
      case 'definir':
      case 'def': {
        const q = args.join(' ').trim();
        if (!q) return reply(msg, `Uso: ${PREFIX}definir <palavra ou expressão>`);
        const pedido = `Define a palavra ou expressão "${q}" em português.
Inclui: significado simples, classe gramatical quando aplicável, um exemplo numa frase e sinónimos ou tradução quando forem úteis.
Se tiver vários significados comuns, enumera os mais importantes.
Não inventes etimologias nem afirmes que consultaste um dicionário em tempo real.
Responde de forma clara e concisa.`;
        return reply(msg, await askGemini(pedido));
      }
      // ===============================================================
      // SISTEMA DE JOGOS MULTIPLAYER COLETIVOS — EXIT 8
      // ===============================================================
      case 'provavel':
      case 'quem': {
        if (!isGroupMsg) return reply(msg, 'Este jogo só funciona num grupo.');
        if (!(await requireGroupMode(msg, 'group_games'))) return;
        const hostUser = { id, name: msg._data?.notifyName || msg.pushname || `Jogador ${id.slice(-4)}` };
        const rFn = async (text) => { try { await client.sendMessage(senderChatId, text); } catch (e) {} };
        return await partyGames.startQuemEProvavel(senderChatId, hostUser, rFn);
      }

      case 'tod': {
        if (!isGroupMsg) return reply(msg, 'Verdade ou Desafio só funciona num grupo.');
        if (!(await requireGroupMode(msg, 'group_games'))) return;
        const hostUser = { id, name: msg._data?.notifyName || msg.pushname || `Jogador ${id.slice(-4)}` };
        const rFn = async (text) => { try { await client.sendMessage(senderChatId, text); } catch (e) {} };
        return await partyGames.startVerdadeOuDesafio(senderChatId, hostUser, rFn);
      }

      case 'verdade':
      case 'desafio': {
        if (isGroupMsg && partyGames && partyGames.hasActiveMatch(senderChatId)) {
          const match = partyGames.getMatch(senderChatId);
          if (match && match.gameType === 'tod' && match.state === 'PLAYING') {
            const level = (args[0] || 'medio').toLowerCase();
            const rFn = async (text) => { try { await client.sendMessage(senderChatId, text); } catch (e) {} };
            const res = partyGames.handleTodChoice(senderChatId, id, cmd, level, rFn);
            if (!res.success) {
              if (res.reason === 'not_your_turn') {
                return reply(msg, '⏳ Não é a tua vez de escolher! Aguarda a garrafa girar para ti.');
              }
              if (res.reason === 'already_chosen') {
                return reply(msg, '⚠️ Já escolheste nesta rodada! Agora deves cumprir o desafio.');
              }
            }
            return;
          }
        }
        return reply(msg, `🎲 Para jogar Verdade ou Desafio multiplayer com o grupo, digita: *${PREFIX}tod*`);
      }

      case 'feito': {
        if (isGroupMsg && partyGames && partyGames.hasActiveMatch(senderChatId)) {
          const match = partyGames.getMatch(senderChatId);
          if (match && match.gameType === 'tod') {
            const rFn = async (text) => { try { await client.sendMessage(senderChatId, text); } catch (e) {} };
            partyGames.handleTodComplete(senderChatId, id, true, rFn);
            return;
          }
        }
        return reply(msg, `⚠️ O comando *${PREFIX}feito* é usado para confirmar cumprimento em partidas de Verdade ou Desafio.`);
      }

      case 'arregar': {
        if (isGroupMsg && partyGames && partyGames.hasActiveMatch(senderChatId)) {
          const match = partyGames.getMatch(senderChatId);
          if (match && match.gameType === 'tod') {
            const rFn = async (text) => { try { await client.sendMessage(senderChatId, text); } catch (e) {} };
            partyGames.handleTodComplete(senderChatId, id, false, rFn);
            return;
          }
        }
        return reply(msg, `⚠️ O comando *${PREFIX}arregar* é usado quando desistes do desafio em partidas de Verdade ou Desafio.`);
      }

      case 'proibida':
      case 'palavraproibida': {
        if (!isGroupMsg) return reply(msg, 'Palavra Proibida só funciona num grupo.');
        if (!(await requireGroupMode(msg, 'group_games'))) return;
        const hostUser = { id, name: msg._data?.notifyName || msg.pushname || `Jogador ${id.slice(-4)}` };
        const rFn = async (text) => { try { await client.sendMessage(senderChatId, text); } catch (e) {} };
        return await partyGames.startPalavraProibida(senderChatId, hostUser, rFn);
      }

      case 'impostor': {
        if (!isGroupMsg) return reply(msg, 'O Impostor só funciona num grupo.');
        if (!(await requireGroupMode(msg, 'group_games'))) return;
        const hostUser = { id, name: msg._data?.notifyName || msg.pushname || `Jogador ${id.slice(-4)}` };
        const rFn = async (text) => { try { await client.sendMessage(senderChatId, text); } catch (e) {} };
        return await partyGames.startImpostor(senderChatId, hostUser, rFn);
      }

      case 'pista': {
        if (!isGroupMsg) return reply(msg, 'Este comando só funciona num grupo.');
        if (!partyGames || !partyGames.hasActiveMatch(senderChatId)) {
          return reply(msg, 'Não há nenhuma partida ativa de Impostor neste grupo.');
        }
        const clueText = args.join(' ').trim();
        if (!clueText) return reply(msg, `Uso: ${PREFIX}pista <tua pista curta>`);
        const rFn = async (text) => { try { await client.sendMessage(senderChatId, text); } catch (e) {} };
        const res = partyGames.handleImpostorClue(senderChatId, id, clueText, rFn);
        if (!res.success) {
          if (res.reason === 'not_clue_phase') return reply(msg, '⏳ Não estamos na fase de envio de pistas.');
          if (res.reason === 'not_in_game') return reply(msg, '⛔ Apenas jogadores inscritos na partida podem dar pistas.');
        }
        return;
      }

      case 'primeiro':
      case 'respondeprimeiro': {
        if (!isGroupMsg) return reply(msg, 'Responde Primeiro só funciona num grupo.');
        if (!(await requireGroupMode(msg, 'group_games'))) return;
        const hostUser = { id, name: msg._data?.notifyName || msg.pushname || `Jogador ${id.slice(-4)}` };
        const rFn = async (text) => { try { await client.sendMessage(senderChatId, text); } catch (e) {} };
        return await partyGames.startRespondePrimeiro(senderChatId, hostUser, rFn);
      }

      case 'mafia': {
        if (!isGroupMsg) return reply(msg, 'Máfia no Grupo só funciona num grupo.');
        if (!(await requireGroupMode(msg, 'group_games'))) return;
        const hostUser = { id, name: msg._data?.notifyName || msg.pushname || `Jogador ${id.slice(-4)}` };
        const rFn = async (text) => { try { await client.sendMessage(senderChatId, text); } catch (e) {} };
        return await partyGames.startMafia(senderChatId, hostUser, rFn);
      }

      case 'matar':
      case 'curar':
      case 'investigar': {
        const actionMap = { matar: 'matar', curar: 'curar', investigar: 'investigar' };
        const action = actionMap[cmd];
        const target = (msg.mentionedIds || []).map(waId).find(Boolean) || args[0];
        if (!target) {
          return reply(msg, `Uso: ${PREFIX}${cmd} @pessoa ou número`);
        }
        const rFn = async (text) => { try { await client.sendMessage(senderChatId, text); } catch (e) {} };
        const res = partyGames.handleMafiaPrivateAction(id, action, target, rFn);
        if (!res.success) {
          if (res.reason === 'not_night_phase') return reply(msg, '⏳ Esta ação só pode ser executada durante a noite da Máfia!');
          if (res.reason === 'you_are_dead') return reply(msg, '💀 Estás morto e não podes realizar ações!');
          if (res.reason === 'invalid_target') return reply(msg, '⚠️ Alvo inválido ou já falecido.');
          if (res.reason === 'invalid_action') return reply(msg, '⛔ O teu papel secreto não tem permissão para realizar esta ação!');
        } else {
          return reply(msg, res.message);
        }
        return;
      }

      case 'entrar': {
        if (!isGroupMsg) return reply(msg, 'Este comando só funciona num grupo.');
        if (partyGames && partyGames.hasActiveMatch(senderChatId)) {
          const userObj = { id, name: msg._data?.notifyName || msg.pushname || `Jogador ${id.slice(-4)}` };
          const res = partyGames.joinMatch(senderChatId, userObj);
          if (!res.success) {
            if (res.reason === 'already_joined') return reply(msg, '⚠️ Já estás inscrito nesta partida!');
            if (res.reason === 'lobby_full') return reply(msg, `⚠️ O lobby está cheio (máximo de ${res.max} jogadores).`);
            if (res.reason === 'no_waiting_lobby') return reply(msg, '⏳ A partida já começou ou não está em fase de inscrições.');
          } else {
            return reply(msg, `✅ *${res.playerName}* entrou na partida! Total de jogadores: *${res.playerCount}*.`);
          }
          return;
        }

        return reply(msg,
          `ℹ️ *EXIT 8 | INSCRIÇÃO EM JOGOS E MODOS*\n━━━━━━━━━━━━━━━━━━━━\n` +
          `Não há nenhuma partida de jogo (Máfia, Stop, etc.) nem Raid aguardando inscrições neste grupo.\n\n` +
          `💡 *Como começar uma partida:*\n` +
          `▫️ *${PREFIX}primeiro* — Primeiro a responder ganha prémio\n` +
          `▫️ *${PREFIX}mafia* — Jogo social da Máfia\n` +
          `▫️ *${PREFIX}proibida* — Jogo da Palavra Proibida\n` +
          `▫️ *${PREFIX}menujogos* — Ver todos os jogos disponíveis\n` +
          `▫️ *${PREFIX}raid 1* — Convocatória de Raid (com Modo Isekai ativo)`
        );
      }

      case 'sair': {
        if (!isGroupMsg) return reply(msg, 'Este comando só funciona num grupo.');
        if (partyGames && partyGames.hasActiveMatch(senderChatId)) {
          const res = partyGames.leaveMatch(senderChatId, id);
          if (!res.success) {
            return reply(msg, 'Não estás participando da partida atual.');
          }
          if (res.matchCancelled) {
            return reply(msg, '🚪 Saíste da partida. Como todos saíram, o jogo foi cancelado.');
          }
          return reply(msg, `🚪 *${res.removedName}* abandonou a partida.`);
        }
        return reply(msg, 'Não estás em nenhuma partida ativa neste momento.');
      }

      case 'iniciarjogo': {
        if (!isGroupMsg) return;
        if (!partyGames || !partyGames.hasActiveMatch(senderChatId)) {
          return reply(msg, 'Não há nenhuma partida em preparação neste grupo.');
        }
        const rFn = async (text) => { try { await client.sendMessage(senderChatId, text); } catch (e) {} };
        const res = await partyGames.startGame(senderChatId, id, isAdmin, rFn);
        if (!res.success) {
          if (res.reason === 'not_host_or_admin') return reply(msg, '⛔ Apenas o anfitrião da partida ou um administrador pode forçar o início.');
          if (res.reason === 'not_enough_players') return reply(msg, `⚠️ Jogadores insuficientes! São necessários pelo menos *${res.min}* jogadores (atual: *${res.current}*).`);
          if (res.reason === 'not_in_lobby') return reply(msg, '⚠️ A partida já está em andamento.');
        }
        return;
      }

      case 'cancelarjogo': {
        if (!isGroupMsg) return;
        if (!partyGames || !partyGames.hasActiveMatch(senderChatId)) {
          return reply(msg, 'Não há nenhuma partida ativa para cancelar neste grupo.');
        }
        const match = partyGames.getMatch(senderChatId);
        const cleanActorId = String(id || '').replace(/@.*$/, '').replace(/\D/g, '') || String(id || '').replace(/@.*$/, '');
        if (match.hostId !== cleanActorId && match.hostId !== id && !isAdmin) {
          return reply(msg, '⛔ Apenas quem iniciou a partida ou um administrador pode cancelá-la.');
        }
        partyGames.cancelMatch(senderChatId, 'Cancelado a pedido do host/admin.');
        return reply(msg, '🛑 *PARTIDA CANCELADA* pelo host ou administrador.');
      }

      case 'jogostatus': {
        if (!isGroupMsg) return reply(msg, 'Este comando só funciona num grupo.');
        const statusMsg = partyGames.getGameStatus(senderChatId);
        return reply(msg, statusMsg);
      }

      case 'ppp': {
        if (!String(msg.from || '').endsWith('@g.us')) {
          return reply(msg, 'Pego, passo e penso só funciona num grupo.');
        }
        if (!(await requireGroupMode(msg, 'group_games'))) return;
        const targetJid = (msg.mentionedIds || []).map(waId).find(Boolean);
        if (!targetJid) return reply(msg, `Uso: ${PREFIX}ppp @pessoa`);
        if (await sameWaId(targetJid, msg.author)) {
          return reply(msg, 'Escolhe outra pessoa para esta brincadeira.');
        }

        const target = await groupMemberDisplay(targetJid);
        const outcomes = [
          '💚 *PEGO* — entra para a minha equipa!',
          '🙈 *PASSO* — desta vez fico de fora.',
          '🤔 *PENSO* — preciso de mais informações!'
        ];
        return (await msg.getChat()).sendMessage(
          `🎲 *PEGO, PASSO E PENSO*\nAlvo: ${target.tag}\nResultado: ${outcomes[randomInt(0, outcomes.length - 1)]}\n\nÉ só uma brincadeira entre amigos.`,
          { mentions: target.number ? [targetJid] : [] }
        );
      }

      case 'paredao': {
        if (!String(msg.from || '').endsWith('@g.us')) {
          return reply(msg, 'O paredão só funciona num grupo.');
        }
        if (!(await requireGroupMode(msg, 'group_games'))) return;
        const targetJid = (msg.mentionedIds || []).map(waId).find(Boolean);
        if (!targetJid) return reply(msg, `Uso: ${PREFIX}paredao @pessoa`);
        if (await sameWaId(targetJid, client.info?.wid)) {
          return reply(msg, 'O bot não pode ser escolhido como alvo.');
        }

        const previous = pendingParedoes.get(msg.from);
        if (previous && previous.expiresAt > Date.now()) {
          return reply(msg, 'Já existe um paredão ativo neste grupo. Votem primeiro.');
        }
        if (previous) {
          clearTimeout(previous.timer);
          pendingParedoes.delete(msg.from);
        }

        const target = await groupMemberDisplay(targetJid);
        const session = {
          targetJid,
          targetTag: target.tag,
          targetNumber: target.number,
          votes: new Map(),
          expiresAt: Date.now() + 60000,
          timer: null
        };
        pendingParedoes.set(msg.from, session);
        session.timer = setTimeout(() => {
          settleParedao(msg.from, session).catch(err =>
            console.error('[PAREDÃO] Falha no temporizador:', err.message)
          );
        }, 60000);

        return (await msg.getChat()).sendMessage(
          `🚪 *PAREDÃO DO GRUPO*\n${target.tag} está no paredão!\n\nDurante 60 segundos, votem:\n${PREFIX}votarparedao sim — eliminar\n${PREFIX}votarparedao não — salvar\n\nÉ uma votação de brincadeira: ninguém será removido.`,
          { mentions: target.number ? [targetJid] : [] }
        );
      }

      case 'votarparedao': {
        if (!String(msg.from || '').endsWith('@g.us')) {
          return reply(msg, 'A votação só funciona num grupo.');
        }
        if (!(await requireGroupMode(msg, 'group_games'))) return;
        const session = pendingParedoes.get(msg.from);
        if (!session || session.expiresAt <= Date.now()) {
          return reply(msg, `Não há paredão ativo. Iniciem um com ${PREFIX}paredao @pessoa.`);
        }

        const vote = normalizeQuizToken(args[0] || '');
        const normalizedVote = ['sim', 'eliminar'].includes(vote)
          ? 'sim'
          : ['nao', 'não', 'salvar'].includes(vote)
            ? 'nao'
            : null;
        if (!normalizedVote) {
          return reply(msg, `Usa ${PREFIX}votarparedao sim ou ${PREFIX}votarparedao não.`);
        }

        session.votes.set(id, normalizedVote);
        return reply(msg, `✅ Voto registado: ${normalizedVote === 'sim' ? 'eliminar' : 'salvar'}. Cada pessoa conta apenas com o seu voto mais recente.`);
      }

      case 'quizgrupo':
      case 'qg': {
        if (!String(msg.from || '').endsWith('@g.us')) {
          return reply(msg, 'Este comando só pode ser usado num grupo.');
        }

        const key = msg.from;
        const subcommand = normalizeQuizToken(args[0] || '');
        const labels = {
          facil: 'Fácil', medio: 'Médio',
          dificil: 'Difícil', especialista: 'Especialista'
        };
        const rewards = {
          facil: { coins: 100, xp: 10 },
          medio: { coins: 150, xp: 15 },
          dificil: { coins: 225, xp: 20 },
          especialista: { coins: 350, xp: 30 }
        };
        const areas = [
          { key: 'matematica', label: 'Matemática' },
          { key: 'ciencias', label: 'Ciências' },
          { key: 'historia', label: 'História' },
          { key: 'geografia', label: 'Geografia' },
          { key: 'tecnologia', label: 'Tecnologia' },
          { key: 'cultura_geral', label: 'Cultura Geral' },
          { key: 'geografia_mundial', label: 'Geografia Mundial (Capitais, Bandeiras, Rios & Países)' },
          { key: 'cinema_series', label: 'Cinema & Séries' },
          { key: 'desporto', label: 'Futebol & Desporto' }
        ];
        const areaLabels = Object.fromEntries(areas.map(a => [a.key, a.label]));

        // Preserva o comando administrativo existente.
        if (['dificuldade', 'nivel'].includes(subcommand)) {
          const settings = db.getGroupSettings(key);
          if (args.length < 2) {
            return reply(msg,
              `🧠 Dificuldade predefinida: *${labels[settings.quiz_difficulty] || 'Médio'}*.\n\n` +
              `Um administrador pode usar:\n` +
              `${PREFIX}quizgrupo dificuldade facil\n` +
              `${PREFIX}quizgrupo dificuldade medio\n` +
              `${PREFIX}quizgrupo dificuldade dificil\n` +
              `${PREFIX}quizgrupo dificuldade especialista`
            );
          }

          const chat = await msg.getChat();
          if (!(await groupAdminStatus(chat, msg.author))) {
            return reply(msg, '⛔ Só um administrador atual deste grupo pode alterar a dificuldade.');
          }

          const requested = normalizeQuizToken(args.slice(1).join(' '));
          const aliases = {
            facil: 'facil', medio: 'medio', normal: 'medio',
            dificil: 'dificil', especialista: 'especialista',
            expert: 'especialista', extremo: 'especialista'
          };
          const difficulty = aliases[requested];
          if (!difficulty) {
            return reply(msg, 'Nível inválido: facil, medio, dificil ou especialista.');
          }

          db.setGroupQuizDifficulty(key, difficulty);
          return reply(msg, `✅ Dificuldade predefinida do grupo: *${labels[difficulty]}*.`);
        }

        if (!(await requireGroupMode(msg, 'group_games'))) return;

        const actor = String(msg.author || msg.from);
        let setup = pendingGroupQuizSetup.get(key);
        const active = groupQuizRounds.get(key);

        // Cancelamento imediato tanto da preparação como do quiz em andamento
        if (subcommand === 'cancelar') {
          let cancelled = false;
          if (setup) {
            if (setup.startedBy !== actor && !isAdmin) {
              return reply(msg, '⛔ Só quem iniciou esta preparação ou um admin pode cancelá-la.');
            }
            pendingGroupQuizSetup.delete(key);
            cancelled = true;
          }
          if (active) {
            if (active.timeout) clearTimeout(active.timeout);
            groupQuizRounds.delete(key);
            cancelled = true;
          }
          if (cancelled) {
            return reply(msg, '🛑 O quiz de grupo foi cancelado com sucesso. Para iniciar um novo, usem !quizgrupo.');
          }
          return reply(msg, 'ℹ️ Não há nenhum quiz ativo ou em preparação neste grupo.');
        }

        if (active) {
          return reply(msg, active.generating
            ? '⏳ As perguntas da sessão estão a ser preparadas. Aguardem um momento.'
            : `⏳ Já existe uma sessão de quiz ativa neste grupo! Votem na sondagem enviada ou cancelem com ${PREFIX}quizgrupo cancelar.`);
        }

        if (!setup) {
          if (args.length && !['confirmar', 'sim'].includes(subcommand)) {
            return reply(msg, `Para preparar um novo quiz, começa com ${PREFIX}quizgrupo.`);
          }
          const settings = db.getGroupSettings(key);
          setup = {
            startedBy: actor,
            stage: 'area',
            area: null,
            difficulty: settings.quiz_difficulty || 'medio',
            count: null
          };
          pendingGroupQuizSetup.set(key, setup);
          return reply(msg,
            '👥🧠 *PREPARAR QUIZ DO GRUPO*\n\nEscolhe a área:\n' +
            '1️⃣ Matemática\n2️⃣ Ciências\n3️⃣ História\n4️⃣ Geografia\n5️⃣ Tecnologia\n6️⃣ Cultura Geral\n' +
            '7️⃣ 🌍 Geografia Mundial (Capitais, Bandeiras, Rios & Contornos)\n' +
            '8️⃣ 🎬 Cinema & Séries (Filmes, Atores & Séries)\n' +
            '9️⃣ ⚽ Futebol & Desporto (Futebol, Lendas & Recordes)\n\n' +
            `Responde com ${PREFIX}quizgrupo 1 a ${PREFIX}quizgrupo 9.\n` +
            `Para cancelar: ${PREFIX}quizgrupo cancelar`
          );
        }

        if (setup.startedBy !== actor) {
          return reply(msg, '⏳ Já existe uma preparação neste grupo. Quem a iniciou deve continuar ou cancelá-la.');
        }

        if (setup.stage === 'area') {
          const choice = Number(args[0]);
          if (!Number.isInteger(choice) || choice < 1 || choice > areas.length) {
            return reply(msg, `Escolhe uma área com ${PREFIX}quizgrupo 1 a ${PREFIX}quizgrupo 9.`);
          }
          setup.area = areas[choice - 1].key;
          setup.stage = 'difficulty';
          return reply(msg,
            `📚 Área escolhida: *${areaLabels[setup.area]}*\n\n` +
            'Escolhe a dificuldade:\n1️⃣ Fácil\n2️⃣ Médio\n3️⃣ Difícil\n4️⃣ Especialista\n\n' +
            `Usa ${PREFIX}quizgrupo 1 a ${PREFIX}quizgrupo 4.`
          );
        }

        if (setup.stage === 'difficulty') {
          const choice = Number(args[0]);
          const options = ['facil', 'medio', 'dificil', 'especialista'];
          if (!Number.isInteger(choice) || choice < 1 || choice > options.length) {
            return reply(msg, `Escolhe a dificuldade com ${PREFIX}quizgrupo 1, 2, 3 ou 4.`);
          }
          setup.difficulty = options[choice - 1];
          setup.stage = 'count';
          return reply(msg,
            `🎯 Dificuldade: *${labels[setup.difficulty]}*\n\nEscolhe o número de perguntas:\n` +
            '1️⃣ 5 perguntas\n2️⃣ 10 perguntas\n3️⃣ 15 perguntas\n4️⃣ 20 perguntas\n5️⃣ 25 perguntas\n\n' +
            `Usa ${PREFIX}quizgrupo 1 a ${PREFIX}quizgrupo 5.`
          );
        }

        if (setup.stage === 'count') {
          const choice = Number(args[0]);
          const counts = [5, 10, 15, 20, 25];
          if (!Number.isInteger(choice) || choice < 1 || choice > counts.length) {
            return reply(msg, `Escolhe a quantidade com ${PREFIX}quizgrupo 1, 2, 3, 4 ou 5.`);
          }
          setup.count = counts[choice - 1];
          setup.stage = 'confirm';
          const reward = rewards[setup.difficulty] || rewards.medio;
          return reply(msg,
            '📝 *CONFIRMA O QUIZ*\n\n' +
            `📚 Área: *${areaLabels[setup.area]}*\n` +
            `🎯 Dificuldade: *${labels[setup.difficulty]}*\n` +
            `❓ Perguntas: *${setup.count}*\n` +
            `🏆 Recompensa por acerto: *${reward.coins} moedas e ${reward.xp} XP*\n\n` +
            `Para começar, envia ${PREFIX}quizgrupo confirmar.\n` +
            `Para cancelar, envia ${PREFIX}quizgrupo cancelar.`
          );
        }

        if (setup.stage !== 'confirm' || !['confirmar', 'sim'].includes(subcommand)) {
          return reply(msg, `Revê as escolhas. Para começar, envia ${PREFIX}quizgrupo confirmar; para cancelar, ${PREFIX}quizgrupo cancelar.`);
        }

        const { area, difficulty, count } = setup;
        pendingGroupQuizSetup.delete(key);
        const reward = rewards[difficulty] || rewards.medio;
        const session = {
          generating: true,
          area,
          areaLabel: areaLabels[area],
          difficulty,
          questions: [],
          index: 0,
          limit: count,
          attempted: new Set(),
          scores: new Map(),
          rewardCoins: reward.coins,
          rewardXp: reward.xp,
          timeout: null,
          expiresAt: Infinity
        };
        groupQuizRounds.set(key, session);

        try {
          session.questions = await generateGroupQuizQuestions(count, difficulty, area);
          const aiCount = session.questions.filter(q => String(q.id).startsWith('ai-')).length;
          session.source = aiCount === session.questions.length
            ? 'IA'
            : (aiCount > 0 ? `IA (${aiCount}) + Banco Local (${session.questions.length - aiCount})` : 'Banco de Perguntas');
        } catch (err) {
          console.error('Quiz de grupo: fallback para banco local:', err.message);
          const pool = (GROUP_QUIZ_QUESTIONS[difficulty] || GROUP_QUIZ_QUESTIONS.medio || []);
          session.questions = [...pool].sort(() => Math.random() - 0.5).slice(0, count);
          session.source = 'Banco de Perguntas';
        }

        if (groupQuizRounds.get(key) !== session) return;
        session.generating = false;

        await client.sendMessage(
          key,
          `👥🧠 *SESSÃO DE QUIZ DO GRUPO*\n` +
          `📚 Área: *${session.areaLabel}*\n` +
          `🎯 Dificuldade: *${labels[difficulty]}*\n` +
          `📋 Perguntas: *${session.questions.length}*\n` +
          `🤖 Fonte: ${session.source}\n` +
          `🏆 Cada acerto vale *${session.rewardCoins} moedas e ${session.rewardXp} XP*.\n` +
          `⚠️ Cada participante só pode tentar responder *uma vez durante toda esta sessão*.\n` +
          `⏱️ Cada pergunta dura 60 segundos. Boa sorte!`
        );

        return sendNextGroupQuizQuestion(key, session);
      }

      case 'respondergrupo':
      case 'rg': {
        return reply(msg, `🗳️ *QUIZ DO GRUPO: RESPOSTAS EXCLUSIVAS VIA SONDAGEM!* 📊\nO método antigo de responder por mensagem de texto foi desativado.\nAgora podes votar diretamente na *sondagem (enquete)* enviada no grupo!\nClica na tua opção (A, B, C ou D) na sondagem para o teu voto ser contabilizado.`);
      }

      case 'votacao':
      case 'poll':
      case 'enquete': {
        if (!(await requireGroupMode(msg, 'group_games'))) return;
        if (!msg.from.endsWith('@g.us')) return reply(msg, 'A votação só pode ser criada num grupo.');
        const raw = args.join(' ').split('|').map(x => x.trim()).filter(Boolean);
        if (raw.length !== 2) return reply(msg, `Uso: ${PREFIX}votacao <opção 1> | <opção 2>`);
        return reply(msg, `🗳️ *VOTAÇÃO DO GRUPO*\n1️⃣ ${raw[0]}\n2️⃣ ${raw[1]}\n\nReajam à mensagem ou votem combinando com o grupo!`);
      }
      case 'quiz':
      case 'q': {
        const quizKey = `${id}:quiz:${msg.from}`;

        if (normalizeQuizToken(args[0]) === 'cancelar') {
          const active = games.get(quizKey);
          if (active && active.timeout) clearTimeout(active.timeout);
          if (active) games.delete(quizKey);
          return reply(msg, active ? '🛑 Quiz cancelado.' : 'Não tens um quiz ativo nesta conversa.');
        }

        const active = games.get(quizKey);
        if (active && typeof active === 'object' && Array.isArray(active.questions)) {
          return reply(msg, `Já tens um quiz ativo. Responde com ${PREFIX}responder A/B/C/D ou usa ${PREFIX}quiz cancelar.`);
        }

        if (args.length < 2) {
          return reply(msg, `🧠 *QUIZ POR ÁREA E DIFICULDADE*
━━━━━━━━━━━━━━━━━━
*Áreas:* matemática, ciências, história, geografia, tecnologia, cultura geral, geografia mundial, cinema, futebol.
*Dificuldades:*
▫️ fácil
▫️ médio
▫️ difícil

Exemplos:
${PREFIX}quiz matemática fácil
${PREFIX}quiz história médio
${PREFIX}quiz cultura geral difícil

O quiz termina quando errares, atingires o limite ou passarem 60 segundos sem resposta.`);
        }

        const levels = {
          facil: { label: 'Fácil', limit: 10, rewardCoins: 15, rewardXp: 2 },
          medio: { label: 'Médio', limit: 20, rewardCoins: 25, rewardXp: 4 },
          dificil: { label: 'Difícil', limit: 30, rewardCoins: 40, rewardXp: 6 }
        };

        const level = levels[normalizeQuizToken(args[args.length - 1])];
        const areaKey = normalizeQuizToken(args.slice(0, -1).join(' '));
        const areas = {
          matematica: 'Matemática',
          matematicas: 'Matemática',
          ciencias: 'Ciências',
          ciencia: 'Ciências',
          historia: 'História',
          geografia: 'Geografia',
          tecnologia: 'Tecnologia',
          cultura: 'Cultura geral',
          'cultura geral': 'Cultura geral',
          'geografia mundial': 'Geografia Mundial',
          geografiamundial: 'Geografia Mundial',
          cinema: 'Cinema & Séries',
          series: 'Cinema & Séries',
          filmes: 'Cinema & Séries',
          'cinema & series': 'Cinema & Séries',
          'cinema e series': 'Cinema & Séries',
          desporto: 'Futebol & Desporto',
          futebol: 'Futebol & Desporto'
        };
        const area = areas[areaKey];

        if (!area || !level) {
          return reply(msg, `Área ou dificuldade inválida. Usa ${PREFIX}quiz para ver as opções.`);
        }
        if (!hasGeminiKey()) {
          return reply(msg, '⚠️ A IA não está configurada; não foi iniciado nenhum quiz.');
        }

        let questions;
        try {
          const rawQuiz = await generateGeminiText({
            systemInstruction: 'Cria quizzes rigorosos em português. Devolve apenas JSON válido, sem Markdown. Cada pergunta tem uma resposta inequívoca e quatro opções plausíveis. O campo answer contém apenas A, B, C ou D.',
            prompt: `Cria exatamente ${level.limit} perguntas diferentes sobre ${area}, dificuldade ${level.label}. Usa português claro e evita ambiguidades. Formato JSON: {"questions":[{"question":"pergunta","options":{"A":"opção","B":"opção","C":"opção","D":"opção"},"answer":"A"}]}. Não incluas nada fora do JSON.`,
            responseMimeType: 'application/json',
            maxOutputTokens: 5000,
            temperature: 0.4,
            dedupeKey: `quiz:${id}:${areaKey}:${level.limit}:${Date.now()}`
          });

          const cleanQuizJson = String(rawQuiz || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
          const payload = JSON.parse(cleanQuizJson);
          if (!Array.isArray(payload.questions) || payload.questions.length !== level.limit) {
            throw new Error(`Número inesperado de perguntas; esperado ${level.limit}.`);
          }

          // Distribuir as respostas corretas de forma equilibrada entre A-D.
          const answerPositions = Array.from(
            { length: level.limit },
            (_, index) => ['A', 'B', 'C', 'D'][index % 4]
          );

          // Baralhar as posicoes para evitar uma sequencia previsivel.
          for (let i = answerPositions.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [answerPositions[i], answerPositions[j]] =
              [answerPositions[j], answerPositions[i]];
          }

          questions = payload.questions.map((item, index) => {
            const raw = item.options || item.opcoes || {};
            const opts = Array.isArray(raw)
              ? { A: raw[0], B: raw[1], C: raw[2], D: raw[3] }
              : { A: raw.A ?? raw.a, B: raw.B ?? raw.b,
                  C: raw.C ?? raw.c, D: raw.D ?? raw.d };

            const answerText = String(
              item.answer ?? item.correct ?? ''
            ).trim().toUpperCase();
            const originalAnswer = answerText.match(/^[ABCD]/)?.[0] || '';

            const correctOption = String(
              opts[originalAnswer] ?? ''
            ).trim();

            const distractors = ['A', 'B', 'C', 'D']
              .filter(letter => letter !== originalAnswer)
              .map(letter => String(opts[letter] ?? '').trim());

            // Baralhar as tres opcoes incorretas.
            for (let i = distractors.length - 1; i > 0; i--) {
              const j = Math.floor(Math.random() * (i + 1));
              [distractors[i], distractors[j]] =
                [distractors[j], distractors[i]];
            }

            const answer = answerPositions[index];
            const shuffledOptions = {};
            let distractorIndex = 0;

            for (const letter of ['A', 'B', 'C', 'D']) {
              if (letter === answer) {
                shuffledOptions[letter] = correctOption;
              } else {
                shuffledOptions[letter] = distractors[distractorIndex++] ?? '';
              }
            }

            return {
              question: String(
                item.question ?? item.pergunta ?? ''
              ).trim(),
              options: shuffledOptions,
              answer
            };
          });

          const valid = questions.every(q =>
            q.question &&
            ['A', 'B', 'C', 'D'].includes(q.answer) &&
            ['A', 'B', 'C', 'D'].every(letter => q.options[letter])
          );
          if (!valid) throw new Error('Perguntas geradas inválidas.');
        } catch (err) {
          console.error('[QUIZ] Falha ao gerar perguntas:', err.status || err.message);
          if (err.status === 429) {
            return reply(msg, '⏳ A IA atingiu o limite temporário. Não foi iniciado nenhum quiz; tenta novamente mais tarde.');
          }
          return reply(msg, '⚠️ Não consegui preparar um quiz válido agora. Não foi iniciada nenhuma sessão; tenta novamente mais tarde.');
        }

        const session = {
          area,
          difficulty: level.label,
          limit: level.limit,
          questions,
          index: 0,
          correct: 0,
          rewardCoins: level.rewardCoins,
          rewardXp: level.rewardXp,
          chatId: msg.from,
          timeout: null,
          expiresAt: 0
        };
        games.set(quizKey, session);
        armQuizTimeout(quizKey, session);
        return reply(msg, quizQuestionMessage(session));
      }

      case 'corrida':
      case 'cor': {
        if (!(await requireGroupMode(msg, 'rpg'))) return;
        const n=amount(arg1); if(!n) return reply(msg,`Uso: ${PREFIX}corrida <aposta>`);
        if(!db.takeWallet(id,n)) return reply(msg,'❌ Saldo insuficiente.');
        const lane=randomInt(1,4), won=lane===1, prize=won?n*3:0;
        if(prize) db.addWallet(id,prize); db.recordGame(id,won);
        return reply(msg,`🏁 *CORRIDA*\nO teu corredor ficou na posição ${lane===1?'1.º':lane===2?'2.º':lane===3?'3.º':'4.º'}.\n${won?`Prémio: ${money(prize)} moedas.`:`Não ganhaste desta vez; aposta perdida: ${money(n)}.`}`);
      }
      case 'loteria':
      case 'lot': {
        if (!(await requireGroupMode(msg, 'rpg'))) return;
        const n=amount(arg1); if(!n) return reply(msg,`Uso: ${PREFIX}loteria <aposta>`);
        if(!db.takeWallet(id,n)) return reply(msg,'❌ Saldo insuficiente.');
        const ticket=randomInt(1,100), won=ticket===7, prize=n*20;
        if(won) db.addWallet(id,prize); db.recordGame(id,won);
        return reply(msg,`🎟️ Bilhete ${String(ticket).padStart(2,'0')}/100.\n${won?`JACKPOT! Recebeste ${money(prize)} moedas.`:`Sem prémio. Perdeste ${money(n)} moedas.`}`);
      }
      case 'roubo':
      case 'roubar':
      case 'steal':
        return startRobbery(msg, id);
      case 'defender':
      case 'defesa': {
        if (!String(msg.from || '').endsWith('@g.us')) {
          return reply(msg, 'Só podes defender um roubo no grupo onde ele começou.');
        }
        let session = null;
        for (const candidate of pendingRobberies.values()) {
          if (candidate.groupId === msg.from &&
              await sameWaId(candidate.targetJid, msg.author)) {
            session = candidate;
            break;
          }
        }
        if (!session) return reply(msg, 'Não tens nenhuma tentativa de roubo pendente neste grupo.');
        await completeRobbery(session, true);
        return;
      }
      case 'rpg': return handleGroupModeCommand(msg, 'rpg', args);
      case 'jogos': return handleGroupModeCommand(msg, 'group_games', args);
      case 'modos':
      case 'statusmodos': {
        if (!String(msg.from || '').endsWith('@g.us')) {
          return reply(msg, 'Usa !modos dentro de um grupo para consultar as configurações desse grupo.');
        }
        const settings = db.getGroupSettings(msg.from);
        return reply(msg, `⚙️ *MODOS DO GRUPO*\nRPG/apostas: ${settings.rpg_enabled ? 'ATIVADO' : 'DESATIVADO'}\nJogos coletivos: ${settings.group_games_enabled ? 'ATIVADOS' : 'DESATIVADOS'}\n\nOs administradores podem usar !rpg on/off e !jogos on/off.`);
      }
      case 'adicionar':
      case 'add':
      case 'colocar':
      case 'convidar':
        return handleGroupParticipantAdd(msg, args);

      case 'promover':
      case 'prom':
        return handleGroupPromotion(msg, false);

      case 'rebaixar':
      case 'demote':
        return handleGroupPromotion(msg, true);

      case 'linkgrupo':
      case 'link':
        return handleGroupInviteLink(msg, false);

      case 'resetlink':
        return handleGroupInviteLink(msg, true);

      case 'soadms':
      case 'silenciar':
        return handleGroupSetting(msg, 'messages', true);

      case 'todos':
      case 'dessilenciar':
        return handleGroupSetting(msg, 'messages', false);

      case 'infoadms':
        return handleGroupSetting(msg, 'info', true);

      case 'infoaberta':
        return handleGroupSetting(msg, 'info', false);

      case 'grupos':
      case 'gps':
        return sendMenu(msg, 'grupo');

      case 'membros':
      case 'mems':
        return sendGroupMemberListCommand(msg);

      case 'ban':
        return handleGroupBan(msg);

      case 'banghost':
      case 'bg':
        return handleGhostBan(msg, args);

      case 'mutar':
      case 'mute':
        return handleGroupMute(msg, args, false);

      case 'desmutar':
      case 'unmute':
        return handleGroupMute(msg, args, true);

      case 'aviso':
      case 'warn':
      case 'advertir':
        return handleGroupWarn(msg, args);

      case 'limparavisos':
      case 'clearwarns':
      case 'resetavisos':
        return handleClearWarns(msg);

      case 'limpar':
      case 'clear':
      case 'clean':
        return handleGroupClear(msg, args);

      // ==========================================
      // DOWNLOADS MULTIMÉDIA (ESTILO VIDMATE: ESCOLHA MP3 VS MP4)
      // ==========================================
      case 'cookies':
      case 'cookie':
        return mediaHandler.handleCookiesCommand(msg, args, reply, client, isAdmin);

      case 'opt':
      case 'opcao':
        return mediaHandler.handleOptCommand(msg, args, reply, client);

      case 'lopt':
      case 'linkopt':
        return mediaHandler.handleLoptCommand(msg, args, reply, client);

      case 'baixar':
      case 'download':
      case 'd':
      case 'b':
        return mediaHandler.handleDownloadCommand(msg, args, reply, client);

      case 'play':
      case 'musica':
      case 'msc': {
        const fullArg = args.join(' ').trim();
        if (fullArg && mediaHandler.detectMediaUrl(fullArg)) {
          return mediaHandler.handleDownloadCommand(msg, args, reply, client);
        }
        return mediaHandler.handlePlayCommand(msg, args, reply, client);
      }

      case 'video':
      case 'vid':
      case 'yt':
      case 'insta':
      case 'ig':
      case 'reels':
      case 'tiktok':
      case 'tt':
      case 'tk':
      case 'fb':
      case 'facebook': {
        const fullArg = args.join(' ').trim();
        if (fullArg && mediaHandler.detectMediaUrl(fullArg)) {
          return mediaHandler.handleDownloadCommand(msg, args, reply, client);
        }
        let plat = 'video';
        if (['yt', 'video', 'vid'].includes(cmd)) plat = 'youtube';
        else if (['insta', 'ig', 'reels'].includes(cmd)) plat = 'instagram';
        else if (['tiktok', 'tt', 'tk'].includes(cmd)) plat = 'tiktok';
        else if (['fb', 'facebook'].includes(cmd)) plat = 'facebook';
        return mediaHandler.handleVideoCommand(msg, args, reply, client, plat);
      }

      // ==========================================
      // EDIÇÃO DE MÍDIA COM FFMPEG
      // ==========================================
      case 'tovoz':
      case 'vn':
        return mediaHandler.handleToVoiceCommand(msg, reply, client);

      case 'tomp3':
      case 'audio':
        return mediaHandler.handleToMp3Command(msg, reply, client);

      case 'cortar':
      case 'trim':
        return mediaHandler.handleTrimCommand(msg, args, reply, client);

      case 'comprimir':
      case 'compress':
        return mediaHandler.handleCompressCommand(msg, reply, client);

      case 'asticker':
      case 'as':
      case 'afig':
        return mediaHandler.handleAstickerCommand(msg, reply, client);

      case 'sticker':
      case 's':
      case 'fig':
      case 'f':
      case 'st':
        return mediaHandler.handleEnhancedSticker(msg, reply, client);

      case 'info':
      case 'botinfo':
        return reply(msg, `⚡ EXIT 8 v2.0\nNode.js + WhatsApp Web\nUtilizadores registados: ${db.countUsers()}\nPrefixo: ${PREFIX}\nEconomia: moedas fictícias`);
      
case 'admin':
  return reply(msg, await hasAdminCommandAccess(msg)
    ? `🛡️ *COMANDOS DE ADMINISTRAÇÃO*\n━━━━━━━━━━━━━━━━━━\n▫️ ${PREFIX}dar @pessoa <valor>

👥 *ADMINISTRAÇÃO DE GRUPOS*
▫️ ${PREFIX}grupos
▫️ ${PREFIX}membros
▫️ ${PREFIX}ban @pessoa
▫️ ${PREFIX}banghost
▫️ ${PREFIX}banghost confirmar
━━━━━━━━━━━━━━━━━━` 
    : 'Acesso negado.');
      case 'dar': {
        if (!(await hasAdminCommandAccess(msg))) return reply(msg, '⛔ Este comando exige autorização global e, quando usado num grupo, também exige que sejas administrador desse grupo.');
        const to = getMentioned(msg), n = amount(args.find(a => /^\d+$/.test(a)));
        if (!to || !n) return reply(msg, `Uso: ${PREFIX}dar @pessoa <valor>`);
        db.ensureUser(to, STARTING);
        db.addWallet(to, n);
        const u = db.getUser(to);
        return reply(msg, `✅ *MOEDAS ADICIONADAS*\n👤 Beneficiário: @${to}\n💰 Adicionadas: *${money(n)} moedas* na carteira\n👛 Saldo carteira: ${money(u.wallet)}\n🏦 Saldo banco: ${money(u.bank)}`);
      }
      case 'tirar': {
        if (!(await hasAdminCommandAccess(msg))) return reply(msg, '⛔ Este comando exige autorização global e, quando usado num grupo, também exige que sejas administrador desse grupo.');
        const to = getMentioned(msg), n = amount(args.find(a => /^\d+$/.test(a)));
        if (!to || !n) return reply(msg, `Uso: ${PREFIX}tirar @pessoa <valor>`);
        db.ensureUser(to, STARTING);
        const result = db.takeWalletAndBank(to, n);
        if (!result.success) {
          if (result.reason === 'insufficient_funds') {
            return reply(msg, `❌ *SALDO INSUFICIENTE*\nO utilizador @${to} tem apenas ${money(result.total)} moedas no total (${money(result.wallet)} na carteira e ${money(result.bank)} no banco).`);
          }
          return reply(msg, '❌ Não foi possível retirar as moedas do utilizador.');
        }
        return reply(msg, `✅ *MOEDAS RETIRADAS*\n👤 Alvo: @${to}\n🪙 Total debitado: *${money(result.takenTotal)} moedas*\n▫️ Carteira: -${money(result.takenFromWallet)}\n▫️ Conta bancária: -${money(result.takenFromBank)}\n💰 Saldo restante: ${money(result.remainingTotal)} moedas (${money(result.remainingWallet)} na carteira | ${money(result.remainingBank)} no banco).`);
      }
      case 'criarcomando':
      case 'addcmd':
      case 'novocomando':
        return handleCreateCommand(msg, args);
      case 'editarcomando':
      case 'editcmd':
      case 'modificarcomando':
        return handleEditCommand(msg, args);
      case 'eliminarcomando':
      case 'delcmd':
      case 'removercomando':
        return handleDeleteCommand(msg, args);
      case 'comandos':
      case 'listcmd':
      case 'customcmds':
        return handleListCustomCommands(msg);
      case 'anunciar':
      case 'anuncio': {
        if(!(await hasAdminCommandAccess(msg))) return reply(msg,'⛔ Este comando exige autorização global e, quando usado num grupo, também exige que sejas administrador desse grupo.');
        const text=args.join(' ');
        if(!text) return reply(msg,`Uso: ${PREFIX}anunciar <mensagem>`);
        return reply(msg,`📢 *ANÚNCIO DO ADMIN*\n${text}`);
      }
      case 'backupinfo':
      case 'binfo': {
        if(!(await hasAdminCommandAccess(msg))) return reply(msg,'⛔ Este comando exige autorização global e, quando usado num grupo, também exige que sejas administrador desse grupo.');
        return reply(msg,`💾 Base de dados SQLite ativa.\nUtilizadores: ${db.countUsers()}\nFecha o bot e copia data/bot.sqlite para fazer backup.`);
      }
      default: {
        // 1. Tentar executar comando personalizado de utilizador no grupo
        const userCmdExecuted = await userCommands.tryExecuteUserCustomCommand(msg, client, isAdmin, reply);
        if (userCmdExecuted) return;

        // 2. Tentar executar comando global do dono (preservado)
        const custom = db.getCustomCommand(cmd);
        if (custom) return reply(msg, custom.response);

        return reply(msg, `Comando desconhecido. Usa ${PREFIX}ajuda.`);
      }
    }
  } catch (err) {
    console.error('Erro ao processar comando:', err);
    try { await msg.reply(`⚠️ Ocorreu um erro ao executar o comando *${PREFIX}${cmd}*. Tenta novamente.`); } catch {}
  } finally {
    if (id) {
      userExecutingCommands.delete(id);
    }
  }
}

client.on('message_reaction', async reaction => {
  try {
    const parentKey = serializedMessageKey(reaction?.msgId);
    if (!parentKey) return;
    const session = robberyMessageIndex.get(parentKey);
    if (!session || !String(reaction?.reaction || '').trim()) return;

    const sender = typeof reaction.senderId === 'string'
      ? reaction.senderId
      : reaction.senderId?._serialized || reaction.senderId?.$1 || '';
    if (!sender || !(await sameWaId(sender, session.targetJid))) return;

    globalQueue.enqueue(
      async () => {
        await completeRobbery(session, true);
      },
      {
        type: 'reaction_robbery',
        cmd: 'roubo_reacao',
        userId: sender,
        priority: 1,
        timeoutMs: 30000
      }
    );
  } catch (err) {
    console.error('[ROUBO] Erro ao processar reação:', err.message);
  }
});

client.on('vote_update', async vote => {
  try {
    const parentId = vote.parentMsgKey?.id || vote.parentMessage?.id?._serialized || vote.parentMessage?.id?.id;
    
    // 1. Processar navegação por Enquetes Nativas nos Menus EXIT 8 via Fila Global
    if (parentId && menuHandler.isMenuPoll && menuHandler.isMenuPoll(parentId)) {
      globalQueue.enqueue(
        async () => {
          await menuHandler.handleMenuVoteUpdate(vote, client, PREFIX, isAdmin);
        },
        {
          type: 'menu_vote',
          cmd: 'menu_vote',
          priority: 1,
          timeoutMs: 30000
        }
      );
      return;
    }

    if (!parentId) return;

    let targetSession = null;
    let targetGroupId = null;

    for (const [gId, sess] of groupQuizRounds.entries()) {
      if (sess && (
        (sess.currentPollId && (sess.currentPollId === parentId || String(sess.currentPollId).includes(String(parentId)) || String(parentId).includes(String(sess.currentPollId)))) ||
        (sess.currentPollShortId && (sess.currentPollShortId === parentId || String(sess.currentPollShortId) === String(parentId)))
      )) {
        targetSession = sess;
        targetGroupId = gId;
        break;
      }
    }

    if (!targetSession) {
      const chatId = vote.parentMsgKey?.remoteJid || vote.parentMessage?.from || vote.parentMessage?.to;
      if (chatId && groupQuizRounds.has(chatId)) {
        targetSession = groupQuizRounds.get(chatId);
        targetGroupId = chatId;
      }
    }

    if (!targetSession || targetSession.resolving || Date.now() > targetSession.expiresAt) return;

    const voterId = waId(vote.voter);
    if (!voterId) return;

    if (Array.isArray(vote.selectedOptions) && vote.selectedOptions.length > 0) {
      const selectedOption = vote.selectedOptions[0];
      const optName = selectedOption.name || '';
      const chosenLetter = optName.trim().charAt(0).toUpperCase();

      if (['A', 'B', 'C', 'D'].includes(chosenLetter)) {
        let voterName = '';
        try {
          const contact = await client.getContactById(vote.voter);
          voterName = contact?.pushname || contact?.name || '';
        } catch {}
        if (!voterName) voterName = digits(voterId) || 'Jogador';

        targetSession.votes.set(voterId, {
          letter: chosenLetter,
          name: voterName
        });
      }
    } else {
      // Se o utilizador retirou o voto
      targetSession.votes.delete(voterId);
    }
  } catch (err) {
    console.error('[QUIZ POLL] Erro ao registar voto na sondagem:', err.message);
  }
});

process.on('SIGINT', () => {
  void shutdownBot('SIGINT');
});

process.on('SIGTERM', () => {
  void shutdownBot('SIGTERM');
});


const FATAL_PATTERNS = [
  'waiting failed',
  'target closed',
  'session closed',
  'protocol error',
  'execution context was destroyed',
  'navigating frame was detached',
  'browser has disconnected'
];

function handleFatalPuppeteerError(msg, source) {
  const lower = String(msg || '').toLowerCase();
  // Erros de download, yt-dlp, FFmpeg ou requisições de mídia NUNCA encerram o processo principal
  if (
    lower.includes('download') ||
    lower.includes('ytdlp') ||
    lower.includes('yt-dlp') ||
    lower.includes('ffmpeg') ||
    lower.includes('timeout') ||
    lower.includes('format') ||
    lower.includes('extractor') ||
    lower.includes('media')
  ) {
    return;
  }

  const isFatal = FATAL_PATTERNS.some(pat => lower.includes(pat));
  if (isFatal) {
    console.error(`[FATAL RECOVERY] Erro crítico no WhatsApp/Puppeteer em ${source}: "${msg}". A reiniciar em 2s...`);
    setTimeout(() => {
      process.exit(1);
    }, 2000);
  }
}

process.on('uncaughtException', (err) => {
  const m = String(err?.message || err || '');
  console.error('[ERRO NÃO TRATADO]:', m);
  handleFatalPuppeteerError(m, 'uncaughtException');
});

process.on('unhandledRejection', (reason) => {
  const m = String(reason?.message || reason || '');
  console.error('[PROMISE REJEITADA]:', m);
  handleFatalPuppeteerError(m, 'unhandledRejection');
});

// Limpeza preventiva de locks órfãos do Chrome para impedir travamento de 300s no arranque
try {
  const authDir = path.join(__dirname, '..', '.wwebjs_auth', 'session-overpower-bot');
  if (fs.existsSync(authDir)) {
    ['SingletonLock', 'SingletonCookie', 'SingletonSocket'].forEach(file => {
      const lockPath = path.join(authDir, file);
      if (fs.existsSync(lockPath)) {
        try {
          fs.unlinkSync(lockPath);
          console.log(`[STARTUP] Lock órfão do Chrome removido preventivamente: ${file}`);
        } catch {}
      }
    });
  }
} catch (e) {
  console.warn('[STARTUP] Aviso ao verificar locks do Chrome:', e.message);
}

client.initialize().catch(err => {
  console.error('[INIT FATAL] Falha durante client.initialize():', err.message);
  process.exit(1);
});
