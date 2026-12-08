'use strict';

const fs = require('fs');
const path = require('path');
const { MessageMedia, Poll } = require('whatsapp-web.js');

// Mapa de enquetes de menu ativas em memória com TTL de 15 minutos
const activeMenuPolls = new Map();
const MENU_POLL_TTL_MS = 15 * 60 * 1000;

// Limpeza periódica de enquetes expiradas
setInterval(() => {
  const now = Date.now();
  for (const [key, item] of activeMenuPolls.entries()) {
    if (now - item.createdAt > MENU_POLL_TTL_MS) {
      activeMenuPolls.delete(key);
    }
  }
}, 60 * 1000).unref();

// Cache de MessageMedia em memória para evitar leituras repetidas do disco
const mediaCache = new Map();

// Espaçador invisível nativo do WhatsApp para ativar o botão "Ler mais..."
const readMore = String.fromCharCode(8206).repeat(4001);

/**
 * Obtém a mídia visual correspondente à categoria solicitada.
 * Se a imagem específica ainda não existir, utiliza menu_principal.jpg ou o avatar padrão como fallback.
 */
/**
 * Salva uma nova imagem dedicada para uma categoria de menu específica e atualiza a cache.
 */
function setCategoryMedia(category, buffer) {
  const assetsDir = path.join(__dirname, '..', 'assets');
  if (!fs.existsSync(assetsDir)) {
    fs.mkdirSync(assetsDir, { recursive: true });
  }

  const fileName = category === 'principal' ? 'menu_principal.jpg' : `menu_${category}.jpg`;
  const fullPath = path.join(assetsDir, fileName);

  fs.writeFileSync(fullPath, buffer);

  try {
    const media = MessageMedia.fromFilePath(fullPath);
    mediaCache.set(category, media);
    return media;
  } catch (err) {
    mediaCache.delete(category);
    console.warn(`[MENU] Erro ao recarregar cache para ${category}:`, err.message);
    return null;
  }
}

function getCategoryMedia(category) {
  if (mediaCache.has(category)) {
    return mediaCache.get(category);
  }

  const assetsDir = path.join(__dirname, '..', 'assets');
  const candidateNames = [
    `menu_${category}.jpg`,
    `menu_${category}.png`,
    `menu_${category}_exit8.jpg`,
    'menu_principal.jpg',
    'avatar-optimized.jpg',
    'riki-nation-avatar.png'
  ];

  for (const name of candidateNames) {
    const fullPath = path.join(assetsDir, name);
    if (fs.existsSync(fullPath)) {
      try {
        const media = MessageMedia.fromFilePath(fullPath);
        mediaCache.set(category, media);
        return media;
      } catch (err) {
        console.warn(`[MENU] Falha ao carregar mídia ${name}:`, err.message);
      }
    }
  }

  return null;
}

/**
 * Conteúdos textuais de cada menu formatados na estética Dark Futurista do EXIT 8
 */
function getMenuContent(category, prefix = '!') {
  const headers = {
    principal: `⚡ *EXIT 8 | SISTEMA CENTRAL*\n` +
      `━━━━━━━━━━━━━━━━━━━━\n\n` +
      `🧭 *DIRETÓRIO GERAL*\n\n` +
      `🎮 *JOGOS & APOSTAS*\n` +
      `▫️ *${prefix}menu jogos*\n\n` +
      `⚔️ *ISEKAI RPG*\n` +
      `▫️ *${prefix}menu isekai*\n\n` +
      `🪙 *ECONOMIA & FINANÇAS*\n` +
      `▫️ *${prefix}menu economia*\n\n` +
      `🏆 *RANKINGS & HALL DA FAMA*\n` +
      `▫️ *${prefix}menu rankings*\n\n` +
      `🧠 *QUIZZES & CONHECIMENTO*\n` +
      `▫️ *${prefix}menu quizzes*\n\n` +
      `⚙️ *OUTROS & UTILIDADES*\n` +
      `▫️ *${prefix}menu outros*\n\n` +
      `🛡️ *PAINEL ADMINISTRATIVO*\n` +
      `▫️ *${prefix}menu admin*\n\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `💡 Vota na enquete abaixo para abrir o menu correspondente.`,

    jogos: `🎮 *EXIT 8 | JOGOS & APOSTAS*
` +
      `━━━━━━━━━━━━━━━━━━━━

` +
      `🎉 *JOGOS MULTIPLAYER COLETIVOS*
` +
      `▫️ *${prefix}provavel* \`[!quem]\`
` +
      `▫️ *${prefix}tod* [facil|medio|dificil]
` +
      `▫️ *${prefix}feito* / *${prefix}arregar*
` +
      `▫️ *${prefix}proibida*
` +
      `▫️ *${prefix}impostor*
` +
      `▫️ *${prefix}pista <texto>*
` +
      `▫️ *${prefix}primeiro*
` +
      `▫️ *${prefix}r <resposta>*
` +
      `▫️ *${prefix}mafia*
` +
      `▫️ *${prefix}matar* / *${prefix}curar* / *${prefix}investigar*

` +
      `⚙️ *CONTROLO DE PARTIDAS*
` +
      `▫️ *${prefix}entrar* / *${prefix}sair*
` +
      `▫️ *${prefix}iniciarjogo*
` +
      `▫️ *${prefix}cancelarjogo*
` +
      `▫️ *${prefix}jogostatus*
` +
      `▫️ *${prefix}votar @pessoa*

` +
      `🎰 *CASSINO & APOSTAS*
` +
      `▫️ *${prefix}crash <aposta>* \`[!c]\`
` +
      `▫️ *${prefix}retirar*
` +
      `▫️ *${prefix}roleta <aposta> <cor>* \`[!rol]\`
` +
      `▫️ *${prefix}dados <aposta>* \`[!dado, !d]\`
` +
      `▫️ *${prefix}slots <aposta>* \`[!slot]\`
` +
      `▫️ *${prefix}cara <aposta> <cara|coroa>* \`[!cc]\`
` +
      `▫️ *${prefix}corrida <aposta>* \`[!cor]\`
` +
      `▫️ *${prefix}loteria <aposta>* \`[!lot]\`

` +
      `🎲 *BRINCADEIRAS EM GRUPO*
` +
      `▫️ *${prefix}ppt <pedra|papel|tesoura>*
` +
      `▫️ *${prefix}adivinhar* \`[!advnum]\`
` +
      `▫️ *${prefix}ppp @pessoa*
` +
      `▫️ *${prefix}paredao @pessoa*
` +
      `▫️ *${prefix}votarparedao sim|nao*
` +
      `▫️ *${prefix}roubo @pessoa*
` +
      `▫️ *${prefix}defender*

` +
      `━━━━━━━━━━━━━━━━━━━━
` +
      `🔙 Voltar: *${prefix}menu*`,

    isekai: `⚔️ *EXIT 8 | MODO ISEKAI RPG*\n` +
      `━━━━━━━━━━━━━━━━━━━━\n\n` +
      `👤 *HERÓI & PROGRESSÃO*\n` +
      `▫️ *${prefix}irpg [classe] [nome]* \`[!criarheroi]\`\n` +
      `▫️ *${prefix}heroi* \`[!ficha, !char]\`\n` +
      `▫️ *${prefix}subirnivel [qtd|auto]* \`[!upar, !evoluir]\`\n` +
      `▫️ *${prefix}up [slot] [níveis]* \`[!upgrade, !melhorar]\`\n` +
      `▫️ *${prefix}setfotoheroi* \`[!isetfoto, !fotoheroi]\`\n` +
      `▫️ *${prefix}stats*\n` +
      `▫️ *${prefix}iinv* \`[!itens]\`\n` +
      `▫️ *${prefix}eq*\n` +
      `▫️ *${prefix}cls*\n` +
      `▫️ *${prefix}xp*\n\n` +
      `🏰 *VILA & EXPLORAÇÃO*\n` +
      `▫️ *${prefix}vil*\n` +
      `▫️ *${prefix}loj*\n` +
      `▫️ *${prefix}icomprar <item>*\n` +
      `▫️ *${prefix}ivender <item>*\n` +
      `▫️ *${prefix}equi <item>*\n` +
      `▫️ *${prefix}uneq <slot>*\n` +
      `▫️ *${prefix}iusar <item>*\n` +
      `▫️ *${prefix}cura* \`[!pousada]\`\n\n` +
      `📜 *GUILDA & DESTINOS*\n` +
      `▫️ *${prefix}registrarguilda*\n` +
      `▫️ *${prefix}subirrank* \`[!promover]\`\n` +
      `▫️ *${prefix}caminho <heroi|vilao>*\n` +
      `▫️ *${prefix}rankav* \`[!ranks]\`\n` +
      `▫️ *${prefix}gui* \`[!mis]\`\n` +
      `▫️ *${prefix}ace <id>*\n\n` +
      `🌋 *DUNGEONS & EXPEDIÇÕES*\n` +
      `▫️ *${prefix}dungeons* \`[!dg]\`\n` +
      `▫️ *${prefix}dungeon solo <1..8> [andares|auto]*\n` +
      `▫️ *${prefix}dungeon inf [andares|auto]* \`[!dg inf]\`\n` +
      `▫️ *${prefix}topdg* \`[!topdungeon]\`\n` +
      `▫️ *${prefix}fugir <1..8|inf>*\n` +
      `▫️ *${prefix}party*\n` +
      `▫️ *${prefix}raid <1..8>*\n` +
      `▫️ *${prefix}entrarraid*\n` +
      `▫️ *${prefix}iniciarraid*\n\n` +
      `🗡️ *COMBATE & DUELOS*\n` +
      `▫️ *${prefix}mob*\n` +
      `▫️ *${prefix}lutar <id_mob>*\n` +
      `▫️ *${prefix}duelo @jogador [aposta]* \`[!du]\`\n` +
      `▫️ *${prefix}sim* \`[!aceitar]\`\n` +
      `▫️ *${prefix}nao* \`[!recusar]\`\n\n` +
      `🏪 *MERCADO ENTRE JOGADORES*\n` +
      `▫️ *${prefix}mer* \`[!of]\`\n` +
      `▫️ *${prefix}anunciaritem <item> <preco>*\n` +
      `▫️ *${prefix}compraritem <id_oferta>*\n` +
      `▫️ *${prefix}cancelaroferta <id_oferta>*\n\n` +
      `⚙️ *CONTROLO (ADMINS)*\n` +
      `▫️ *${prefix}isekai on* \`[!is+]\`\n` +
      `▫️ *${prefix}isekai off* \`[!is-]\`\n` +
      `▫️ *${prefix}is*\n\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `🔙 Voltar: *${prefix}menu*`,

    economia: `🪙 *EXIT 8 | ECONOMIA & FINANÇAS*
` +
      `━━━━━━━━━━━━━━━━━━━━

` +
      `💰 *CARTEIRA & BANCO*
` +
      `▫️ *${prefix}saldo* \`[!bal, !banco]\`
` +
      `▫️ *${prefix}diario* \`[!daily, !d]\`
` +
      `▫️ *${prefix}depositar <valor|tudo>* \`[!dep, !deptudo]\`
` +
      `▫️ *${prefix}sacar <valor|tudo>* \`[!levantar, !sacartudo]\`
` +
      `▫️ *${prefix}pagar @pessoa <valor>* \`[!pix, !pay]\`
` +
      `▫️ *${prefix}extrato [limite]*
` +
      `▫️ *${prefix}economia*

` +
      `🏛️ *BANCO ESTATAL & EMPRÉSTIMOS*
` +
      `▫️ *${prefix}emprestimo <valor>* \`[!loan]\`
` +
      `▫️ *${prefix}pagaremprestimo [valor|tudo]* \`[!quitar]\`
` +
      `▫️ *${prefix}divida* \`[!debitos]\`

` +
      `🏢 *INVESTIMENTOS & IMÓVEIS (RENDA PASSIVA)*
` +
      `▫️ *${prefix}imoveis* \`[!ativos]\`
` +
      `▫️ *${prefix}comprarimovel <id>* \`[!comprarprop]\`
` +
      `▫️ *${prefix}meusimoveis* \`[!portfolio]\`
` +
      `▫️ *${prefix}aluguel* \`[!coletaraluguel, !rendas]\`

` +
      `💼 *CARREIRA & TRABALHO*
` +
      `▫️ *${prefix}funcoes* \`[!jobs]\`
` +
      `▫️ *${prefix}funcao <nome>* \`[!job]\`
` +
      `▫️ *${prefix}trabalhar* \`[!t, !w]\`
` +
      `▫️ *${prefix}salario* \`[!sal]\`
` +
      `▫️ *${prefix}curriculo* \`[!cv]\`

` +
      `🛍️ *LOJA & CONSUMÍVEIS*
` +
      `▫️ *${prefix}loja* \`[!shop]\`
` +
      `▫️ *${prefix}comprar <item>* \`[!buy]\`
` +
      `▫️ *${prefix}inventario* \`[!inv, !i]\`
` +
      `▫️ *${prefix}usar <item>*

` +
      `━━━━━━━━━━━━━━━━━━━━
` +
      `🔙 Voltar: *${prefix}menu*`,

    rankings: `🏆 *EXIT 8 | RANKINGS & HALL DA FAMA*\n` +
      `━━━━━━━━━━━━━━━━━━━━\n\n` +
      `📊 *CLASSIFICAÇÕES*\n` +
      `▫️ *${prefix}top* \`[!lb]\`\n` +
      `▫️ *${prefix}rank* \`[!r]\`\n` +
      `▫️ *${prefix}rank <categoria>*\n` +
      `▫️ *${prefix}votar <categoria> @pessoa* \`[!vote]\`\n` +
      `▫️ *${prefix}categorias*\n` +
      `▫️ *${prefix}topcomandos* \`[!topcmds]\`\n` +
      `▫️ *${prefix}topdg* \`[!topdungeon]\`\n` +
      `▫️ *${prefix}rankav*\n\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `🔙 Voltar: *${prefix}menu*`,

    quizzes: `🧠 *EXIT 8 | QUIZZES & CONHECIMENTO*\n` +
      `━━━━━━━━━━━━━━━━━━━━\n\n` +
      `👤 *QUIZ INDIVIDUAL*\n` +
      `▫️ *${prefix}quiz* \`[!q]\`\n` +
      `▫️ *${prefix}quiz <área> [dificuldade]*\n` +
      `▫️ *${prefix}responder <A|B|C|D>* \`[!resp, !r]\`\n` +
      `▫️ *${prefix}quiz cancelar*\n\n` +
      `👥 *QUIZ DE GRUPO (ENQUETE)*\n` +
      `▫️ *${prefix}quizgrupo [área] [dificuldade]* \`[!qg]\`\n` +
      `▫️ *${prefix}quizgrupo dificuldade <nível>*\n` +
      `▫️ *${prefix}quizgrupo cancelar*\n\n` +
      `📚 *ÁREAS:* Geral | Geografia | Bandeiras | História | Ciências | Tecnologia | Matemática | Anime\n\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `🔙 Voltar: *${prefix}menu*`,

    outros: `⚙️ *EXIT 8 | UTILIDADES & DOWNLOADS*
` +
      `━━━━━━━━━━━━━━━━━━━━

` +
      `📥 *DOWNLOADS DE MÍDIA (FFMPEG)*
` +
      `▫️ *${prefix}play <nome|link>* \`[!musica, !msc]\`
` +
      `▫️ *${prefix}opt <1-10>* (Escolher da pesquisa)
` +
      `▫️ *${prefix}lopt <1|2>* (1: MP3 Áudio | 2: MP4 Vídeo)
` +
      `▫️ *${prefix}baixar <link|nome>* \`[!download, !d, !b]\`
` +
      `▫️ *${prefix}video <link|nome>* \`[!yt, !vid]\`
` +
      `▫️ *${prefix}insta <link>* \`[!ig, !reels]\`
` +
      `▫️ *${prefix}tiktok <link>* \`[!tt, !tk]\`
` +
      `▫️ *${prefix}fb <link>* \`[!facebook]\`

` +
      `🎬 *CONVERSÃO & EDIÇÃO DE MÍDIA*
` +
      `▫️ *${prefix}tovoz* \`[!vn]\`
` +
      `▫️ *${prefix}tomp3* \`[!audio]\`
` +
      `▫️ *${prefix}cortar <00:00> <00:15>* \`[!trim]\`
` +
      `▫️ *${prefix}comprimir* \`[!compress]\`

` +
      `🖼️ *PESQUISA DE IMAGENS & STICKERS*
` +
      `▫️ *${prefix}img <pesquisa>*
` +
      `▫️ *${prefix}img <pesquisa> <1-5>*
` +
      `▫️ *${prefix}img2 <pesquisa>*
` +
      `▫️ *${prefix}imghelp*
` +
      `▫️ *${prefix}sticker* \`[!s, !fig, !f]\`
` +
      `▫️ *${prefix}asticker* \`[!as, !afig]\`
` +
      `▫️ *${prefix}toimg*
` +
      `▫️ *${prefix}setperfil* \`[!fotoperfil, !setfoto]\`
` +
      `▫️ *${prefix}delperfil* \`[!delfoto]\`

` +
      `🤖 *INTELIGÊNCIA ARTIFICIAL (GOOGLE GEMINI)*
` +
      `▫️ *${prefix}ia <pergunta>* \`[!ai]\`
` +
      `▫️ *${prefix}pesquisar <tema>* \`[!busca]\`
` +
      `▫️ *${prefix}definir <palavra>* \`[!def]\`

` +
      `🛠️ *COMANDOS PERSONALIZADOS*
` +
      `▫️ *${prefix}cc* \`[!cchelp]\`
` +
      `▫️ *${prefix}ccriar <nome> <resposta>* \`[!addcc]\`
` +
      `▫️ *${prefix}cedit <nome> <nova_resposta>*
` +
      `▫️ *${prefix}cmeus*
` +
      `▫️ *${prefix}clistar*
` +
      `▫️ *${prefix}cdel <nome>*

` +
      `⚡ *SISTEMA & CONTA*
` +
      `▫️ *${prefix}registo*
` +
      `▫️ *${prefix}ping* \`[!ms]\`
` +
      `▫️ *${prefix}fila* \`[!statusfila]\`
` +
      `▫️ *${prefix}info* \`[!botinfo]\`
` +
      `▫️ *${prefix}votacao <op1> | <op2>* \`[!poll]\`

` +
      `━━━━━━━━━━━━━━━━━━━━
` +
      `🔙 Voltar: *${prefix}menu*`,

    admin: `🛡️ *EXIT 8 | PAINEL ADMINISTRATIVO & DONO*\n` +
      `━━━━━━━━━━━━━━━━━━━━\n\n` +
      `👥 *ADMINISTRAÇÃO DE GRUPO*\n` +
      `▫️ *${prefix}modos*\n` +
      `▫️ *${prefix}rpg on|off*\n` +
      `▫️ *${prefix}jogos on|off*\n` +
      `▫️ *${prefix}isekai on* \`[!is+]\`\n` +
      `▫️ *${prefix}isekai off* \`[!is-]\`\n` +
      `▫️ *${prefix}botestabilizar* \`[!bestab]\`\n` +
      `▫️ *${prefix}membros* \`[!mems]\`\n` +
      `▫️ *${prefix}adicionar <número>* \`[!add]\`\n` +
      `▫️ *${prefix}promover @pessoa*\n` +
      `▫️ *${prefix}rebaixar @pessoa*\n` +
      `▫️ *${prefix}ban @pessoa*\n` +
      `▫️ *${prefix}banghost* \`[!bg]\`\n` +
      `▫️ *${prefix}mutar @pessoa*\n` +
      `▫️ *${prefix}desmutar @pessoa*\n` +
      `▫️ *${prefix}aviso @pessoa*\n` +
      `▫️ *${prefix}limpar [1-100]*\n` +
      `▫️ *${prefix}linkgrupo*\n` +
      `▫️ *${prefix}resetlink*\n` +
      `▫️ *${prefix}soadms*\n` +
      `▫️ *${prefix}todos*\n\n` +
      `👑 *EXCLUSIVO DO DONO*\n` +
      `▫️ *${prefix}dono* \`[!mdono]\`\n` +
      `▫️ *${prefix}dar @pessoa <valor>*\n` +
      `▫️ *${prefix}tirar @pessoa <valor>*\n` +
      `▫️ *${prefix}anunciar <mensagem>*\n` +
      `▫️ *${prefix}botstatus*\n` +
      `▫️ *${prefix}fila* \`[!statusfila]\`\n` +
      `▫️ *${prefix}botreset* \`[!restart]\`\n` +
      `▫️ *${prefix}botgrupos* \`[!bgroups]\`\n` +
      `▫️ *${prefix}botbloquear*\n` +
      `▫️ *${prefix}botdesbloquear*\n` +
      `▫️ *${prefix}botpermitir*\n` +
      `▫️ *${prefix}botrestrito on|off*\n` +
      `▫️ *${prefix}cpub <msg>*\n` +
      `▫️ *${prefix}cpriv <msg>*\n` +
      `▫️ *${prefix}csub <id>*\n` +
      `▫️ *${prefix}crem <id>*\n` +
      `▫️ *${prefix}fotobot*\n\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `🔙 Voltar: *${prefix}menu*`
  };

  let content = headers[category] || headers.principal;
  if (!content.includes(readMore)) {
    content = content.replace('━━━━━━━━━━━━━━━━━━━━\n', `━━━━━━━━━━━━━━━━━━━━\n${readMore}\n`);
  }
  return content;
}


async function sendMainMenu(msg, client, prefix = '!') {
  const text = getMenuContent('principal', prefix);
  const media = getCategoryMedia('principal');
  const targetChat = msg.from;

  // 1. Enviar imagem temática com legenda introdutória
  if (media) {
    try {
      await client.sendMessage(targetChat, media, { caption: text });
    } catch (err) {
      console.warn('[MENU] Falha ao enviar mídia do menu principal:', err.message);
      await client.sendMessage(targetChat, text);
    }
  } else {
    await client.sendMessage(targetChat, text);
  }

  // 2. Enviar Enquete Nativa do WhatsApp para navegação
  const pollTitle = 'EXIT 8 — ESCOLHE O TEU DESTINO:';
  const pollOptions = [
    '🎮 Jogos',
    '⚔️ Isekai RPG',
    '🪙 Economia',
    '🏆 Rankings',
    '🧠 Quizzes',
    '⚙️ Outros comandos'
  ];

  try {
    const poll = new Poll(pollTitle, pollOptions, { allowMultipleAnswers: false });
    const pollMsg = await client.sendMessage(targetChat, poll);
    const pollId = pollMsg?.id?._serialized || pollMsg?.id?.id || String(pollMsg?.id || '');

    if (pollId) {
      activeMenuPolls.set(pollId, {
        type: 'main_menu',
        chatId: targetChat,
        createdAt: Date.now()
      });
      // Também indexar por ID curto
      if (pollMsg?.id?.id) {
        activeMenuPolls.set(pollMsg.id.id, {
          type: 'main_menu',
          chatId: targetChat,
          createdAt: Date.now()
        });
      }
    }
  } catch (err) {
    console.warn('[MENU] Falha ao criar enquete nativa do menu:', err.message);
  }
}

/**
 * Envia um Submenu temático com a imagem própria da categoria e opções/atalhos.
 */
async function sendSubMenu(msg, client, category, prefix = '!') {
  const text = getMenuContent(category, prefix);
  const media = getCategoryMedia(category);
  const targetChat = msg.from;

  if (media) {
    try {
      await client.sendMessage(targetChat, media, { caption: text });
      return;
    } catch (err) {
      console.warn(`[MENU] Falha ao enviar mídia do submenu ${category}:`, err.message);
    }
  }

  await client.sendMessage(targetChat, text);
}

/**
 * Processador de eventos de votação de enquetes de menu (chamado em vote_update)
 */
async function handleMenuVoteUpdate(vote, client, prefix = '!', isAdminCheckFn) {
  try {
    const parentId = vote.parentMsgKey?.id || vote.parentMessage?.id?._serialized || vote.parentMessage?.id?.id;
    if (!parentId) return false;

    const pollData = activeMenuPolls.get(parentId) ||
                     (vote.parentMessage?.id?.id ? activeMenuPolls.get(vote.parentMessage.id.id) : null);

    if (!pollData) return false;

    // Se o utilizador desmarcou o voto
    if (!Array.isArray(vote.selectedOptions) || vote.selectedOptions.length === 0) {
      return true;
    }

    const selectedName = String(vote.selectedOptions[0]?.name || '').trim();
    const chatId = pollData.chatId || vote.parentMsgKey?.remoteJid || vote.parentMessage?.from;
    const voterJid = vote.voter;
    const dummyMsg = { from: chatId, author: voterJid };

    if (selectedName.includes('Jogos')) {
      await sendSubMenu(dummyMsg, client, 'jogos', prefix);
      return true;
    }
    if (selectedName.includes('Isekai')) {
      await sendSubMenu(dummyMsg, client, 'isekai', prefix);
      return true;
    }
    if (selectedName.includes('Economia')) {
      await sendSubMenu(dummyMsg, client, 'economia', prefix);
      return true;
    }
    if (selectedName.includes('Rankings')) {
      await sendSubMenu(dummyMsg, client, 'rankings', prefix);
      return true;
    }
    if (selectedName.includes('Quizzes')) {
      await sendSubMenu(dummyMsg, client, 'quizzes', prefix);
      return true;
    }
    if (selectedName.includes('Outros')) {
      await sendSubMenu(dummyMsg, client, 'outros', prefix);
      return true;
    }
    if (selectedName.includes('Principal') || selectedName.includes('Voltar')) {
      await sendMainMenu(dummyMsg, client, prefix);
      return true;
    }

    return true;
  } catch (err) {
    console.error('[MENU POLL] Erro ao processar voto de menu:', err.message);
    return false;
  }
}

function isMenuPoll(id) {
  if (!id) return false;
  return activeMenuPolls.has(id);
}

module.exports = {
  sendMainMenu,
  sendSubMenu,
  handleMenuVoteUpdate,
  isMenuPoll,
  getMenuContent,
  getCategoryMedia,
  setCategoryMedia
};
