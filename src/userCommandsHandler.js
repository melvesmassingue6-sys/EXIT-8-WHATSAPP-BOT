// src/userCommandsHandler.js - Gestão e Execução de Comandos Personalizados dos Utilizadores
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { MessageMedia } = require('whatsapp-web.js');
const db = require('./store');

const STICKER_DIR = path.join(__dirname, '..', 'data', 'custom_stickers');
fs.mkdirSync(STICKER_DIR, { recursive: true });

function cleanCmdName(name) {
  return String(name || '').toLowerCase().trim().replace(/^!+/, '');
}

async function isGroupAdminOrBotOwner(msg, client, isAdminFn) {
  if (await isAdminFn(msg)) return true;
  if (!msg.from.endsWith('@g.us')) return false;
  try {
    const chat = await msg.getChat();
    const senderId = msg.author || msg.from;
    const authorDigits = String(senderId).replace(/\D/g, '');
    const participant = (chat.participants || []).find(p => String(p.id?._serialized || p.id).replace(/\D/g, '') === authorDigits);
    return Boolean(participant && (participant.isAdmin || participant.isSuperAdmin));
  } catch {
    return false;
  }
}

async function handleUserCommands(msg, cmd, args, client, isAdminFn, replyFn, prefix = '!') {
  const isGroup = msg.from.endsWith('@g.us');
  if (!isGroup) {
    return replyFn(msg, 'ℹ️ Os comandos personalizados de utilizador operam exclusivamente dentro de grupos.');
  }

  const groupId = msg.from;
  const senderId = msg.author || msg.from;

  switch (cmd) {
    case 'cc':
    case 'cchelp':
    case 'ajudacc': {
      const text = `🎨 *COMANDOS PERSONALIZADOS DO GRUPO*
━━━━━━━━━━━━━━━━━━━━
Cria e gere até *5 comandos exclusivos* por utilizador neste grupo!

📝 *CRIAÇÃO E GESTÃO:*
▫️ *${prefix}ccriar <nome> <emoji/texto>* — Criar comando com texto ou emoji
▫️ *${prefix}ccriar <nome>* (a responder a um sticker) — Criar comando com sticker
▫️ *${prefix}cedit <nome> <novo_conteudo>* — Alterar texto/emoji ou sticker citado
▫️ *${prefix}cmeus* — Listar os teus comandos criados e o estado (Privado/Público)
▫️ *${prefix}cpriv <nome>* — Tornar comando privado (apenas tu podes usar)
▫️ *${prefix}cpub <nome>* — Tornar comando público (todos no grupo podem usar)
▫️ *${prefix}cdel <nome>* — Apagar comando teu

🛡️ *ADMINISTRAÇÃO DO GRUPO:*
▫️ *${prefix}clistar* — Ver todos os comandos criados no grupo
▫️ *${prefix}crem <nome>* — Remover comando inapropriado
▫️ *${prefix}csub <nome> <conteudo>* — Substituir conteúdo de um comando
━━━━━━━━━━━━━━━━━━━━
💡 *Limite:* Máximo de 5 comandos por membro.`;
      return replyFn(msg, text);
    }

    case 'ccriar':
    case 'addcc': {
      const cmdName = cleanCmdName(args[0]);
      if (!cmdName || !/^[a-z0-9_]{1,20}$/.test(cmdName)) {
        return replyFn(msg, `❌ Nome de comando inválido. Usa apenas letras e números (máx. 20 carateres).\nExemplo: *${prefix}ccriar feliz 😎*`);
      }

      // Proteger comandos reservados do sistema
      const reserved = ['ajuda', 'menu', 'dono', 'registo', 'ping', 'irpg', 'perfil', 'is+', 'is-', 'mi', 'cc', 'cmeus'];
      if (reserved.includes(cmdName)) {
        return replyFn(msg, `⛔ O nome *${prefix}${cmdName}* é reservado pelo sistema e não pode ser utilizado.`);
      }

      const count = db.getUserCustomCommandCount(groupId, senderId);
      if (count >= 5) {
        return replyFn(msg, `⚠️ Atingiste o limite máximo de *5 comandos personalizados* neste grupo. Apaga um com *${prefix}cdel <nome>* para criar outro.`);
      }

      let type = 'text';
      let content = args.slice(1).join(' ').trim();

      // Verificar se é sticker respondido
      let quotedMsg = null;
      if (msg.hasQuotedMsg) {
        try { quotedMsg = await msg.getQuotedMessage(); } catch {}
      }

      if (quotedMsg && quotedMsg.hasMedia) {
        try {
          const media = await quotedMsg.downloadMedia();
          if (media && media.mimetype && media.mimetype.includes('webp')) {
            const hash = crypto.createHash('sha256').update(media.data).digest('hex');
            const stickerPath = path.join(STICKER_DIR, `${hash}.webp`);
            if (!fs.existsSync(stickerPath)) {
              fs.writeFileSync(stickerPath, Buffer.from(media.data, 'base64'));
            }
            type = 'sticker';
            content = stickerPath;
          }
        } catch (err) {
          console.error('[CC] Erro ao descarregar sticker:', err);
        }
      }

      if (!content) {
        return replyFn(msg, `Uso: *${prefix}ccriar <nome> <emoji/texto>* ou responde a um sticker com *${prefix}ccriar <nome>*.`);
      }

      const res = db.createUserCustomCommand(groupId, senderId, cmdName, type, content, 0);
      if (!res.success) {
        if (res.reason === 'already_exists') {
          return replyFn(msg, `⚠️ Já existe um comando chamado *${prefix}${cmdName}* neste grupo.`);
        }
        return replyFn(msg, `❌ Erro ao criar comando: ${res.reason}`);
      }

      const typeDesc = type === 'sticker' ? 'Sticker 🖼️' : `Texto/Emoji: ${content}`;
      return replyFn(msg, `✅ *COMANDO PERSONALIZADO CRIADO!*\n▫️ Comando: *${prefix}${cmdName}*\n▫️ Tipo: ${typeDesc}\n▫️ Visibilidade: 🔒 *Privado* (usa *${prefix}cpub ${cmdName}* para partilhar com o grupo)\n▫️ Teus comandos: *${count + 1}/5 vagas usadas*`);
    }

    case 'cedit': {
      const cmdName = cleanCmdName(args[0]);
      if (!cmdName) return replyFn(msg, `Uso: *${prefix}cedit <nome> <novo_conteudo>* ou responde a um sticker.`);

      const existing = db.getUserCustomCommand(groupId, cmdName);
      if (!existing) return replyFn(msg, `❌ O comando *${prefix}${cmdName}* não existe neste grupo.`);

      const isOwner = String(existing.user_id).replace(/\D/g, '') === String(senderId).replace(/\D/g, '');
      const isAdmin = await isGroupAdminOrBotOwner(msg, client, isAdminFn);
      if (!isOwner && !isAdmin) {
        return replyFn(msg, '⛔ Só podes editar os teus próprios comandos.');
      }

      let type = 'text';
      let content = args.slice(1).join(' ').trim();

      let quotedMsg = null;
      if (msg.hasQuotedMsg) {
        try { quotedMsg = await msg.getQuotedMessage(); } catch {}
      }

      if (quotedMsg && quotedMsg.hasMedia) {
        try {
          const media = await quotedMsg.downloadMedia();
          if (media && media.mimetype && media.mimetype.includes('webp')) {
            const hash = crypto.createHash('sha256').update(media.data).digest('hex');
            const stickerPath = path.join(STICKER_DIR, `${hash}.webp`);
            if (!fs.existsSync(stickerPath)) {
              fs.writeFileSync(stickerPath, Buffer.from(media.data, 'base64'));
            }
            type = 'sticker';
            content = stickerPath;
          }
        } catch {}
      }

      if (!content) {
        return replyFn(msg, `Uso: *${prefix}cedit ${cmdName} <novo_conteudo>*`);
      }

      db.updateUserCustomCommand(groupId, cmdName, { type, content });
      return replyFn(msg, `✅ *COMANDO ATUALIZADO!*\nO comando *${prefix}${cmdName}* foi atualizado com sucesso.`);
    }

    case 'cmeus': {
      const list = db.listUserCustomCommands(groupId, senderId);
      if (!list.length) {
        return replyFn(msg, `ℹ️ Ainda não criaste nenhum comando personalizado neste grupo.\nUsa *${prefix}ccriar <nome> <emoji>* para criar o teu primeiro! (Limite: 5)`);
      }

      let text = `📋 *OS TEUS COMANDOS PERSONALIZADOS (${list.length}/5)*\n━━━━━━━━━━━━━━━━━━━━\n`;
      list.forEach((c, idx) => {
        const vis = c.is_public ? '🌐 Público' : '🔒 Privado';
        const t = c.type === 'sticker' ? 'Sticker' : c.content;
        text += `${idx + 1}. *${prefix}${c.name}* [${vis}] — ${t.slice(0, 40)}\n`;
      });
      text += `━━━━━━━━━━━━━━━━━━━━\n💡 Alterna visibilidade com *${prefix}cpub <nome>* ou *${prefix}cpriv <nome>*.`;
      return replyFn(msg, text);
    }

    case 'cpriv': {
      const cmdName = cleanCmdName(args[0]);
      if (!cmdName) return replyFn(msg, `Uso: *${prefix}cpriv <nome>*`);

      const c = db.getUserCustomCommand(groupId, cmdName);
      if (!c) return replyFn(msg, `❌ O comando *${prefix}${cmdName}* não existe.`);

      const isOwner = String(c.user_id).replace(/\D/g, '') === String(senderId).replace(/\D/g, '');
      const isAdmin = await isGroupAdminOrBotOwner(msg, client, isAdminFn);
      if (!isOwner && !isAdmin) return replyFn(msg, '⛔ Não tens permissão para alterar este comando.');

      db.updateUserCustomCommand(groupId, cmdName, { is_public: 0 });
      return replyFn(msg, `🔒 O comando *${prefix}${cmdName}* é agora *PRIVADO*. Apenas tu o podes executar.`);
    }

    case 'cpub': {
      const cmdName = cleanCmdName(args[0]);
      if (!cmdName) return replyFn(msg, `Uso: *${prefix}cpub <nome>*`);

      const c = db.getUserCustomCommand(groupId, cmdName);
      if (!c) return replyFn(msg, `❌ O comando *${prefix}${cmdName}* não existe.`);

      const isOwner = String(c.user_id).replace(/\D/g, '') === String(senderId).replace(/\D/g, '');
      const isAdmin = await isGroupAdminOrBotOwner(msg, client, isAdminFn);
      if (!isOwner && !isAdmin) return replyFn(msg, '⛔ Não tens permissão para alterar este comando.');

      db.updateUserCustomCommand(groupId, cmdName, { is_public: 1 });
      return replyFn(msg, `🌐 O comando *${prefix}${cmdName}* é agora *PÚBLICO*. Todos os membros do grupo podem utilizá-lo.`);
    }

    case 'cdel': {
      const cmdName = cleanCmdName(args[0]);
      if (!cmdName) return replyFn(msg, `Uso: *${prefix}cdel <nome>*`);

      const c = db.getUserCustomCommand(groupId, cmdName);
      if (!c) return replyFn(msg, `❌ O comando *${prefix}${cmdName}* não existe.`);

      const isOwner = String(c.user_id).replace(/\D/g, '') === String(senderId).replace(/\D/g, '');
      const isAdmin = await isGroupAdminOrBotOwner(msg, client, isAdminFn);
      if (!isOwner && !isAdmin) return replyFn(msg, '⛔ Apenas o criador ou administradores podem apagar este comando.');

      db.deleteUserCustomCommand(groupId, cmdName);
      return replyFn(msg, `🗑️ Comando *${prefix}${cmdName}* eliminado. Vaga libertada para criação.`);
    }

    case 'clistar': {
      const isAdmin = await isGroupAdminOrBotOwner(msg, client, isAdminFn);
      if (!isAdmin) return replyFn(msg, '⛔ Apenas administradores do grupo podem listar todos os comandos.');

      const all = db.listAllGroupCustomCommands(groupId);
      if (!all.length) return replyFn(msg, 'ℹ️ Ainda não existem comandos personalizados registados neste grupo.');

      let text = `📜 *TODOS OS COMANDOS DO GRUPO (${all.length})*\n━━━━━━━━━━━━━━━━━━━━\n`;
      all.forEach((c, idx) => {
        const vis = c.is_public ? '🌐' : '🔒';
        const type = c.type === 'sticker' ? 'Sticker' : c.content.slice(0, 30);
        const creatorDigits = String(c.user_id).replace(/\D/g, '').slice(-4);
        text += `${idx + 1}. *${prefix}${c.name}* ${vis} (Criador: ...${creatorDigits}) — ${type}\n`;
      });
      text += `━━━━━━━━━━━━━━━━━━━━\n💡 Admin pode remover com *${prefix}crem <nome>*.`;
      return replyFn(msg, text);
    }

    case 'crem': {
      const isAdmin = await isGroupAdminOrBotOwner(msg, client, isAdminFn);
      if (!isAdmin) return replyFn(msg, '⛔ Acesso exclusivo aos administradores do grupo.');

      const cmdName = cleanCmdName(args[0]);
      if (!cmdName) return replyFn(msg, `Uso: *${prefix}crem <nome>*`);

      const c = db.getUserCustomCommand(groupId, cmdName);
      if (!c) return replyFn(msg, `❌ O comando *${prefix}${cmdName}* não foi encontrado.`);

      db.deleteUserCustomCommand(groupId, cmdName);
      db.logIsekaiAudit(groupId, 'admin_delete_cmd', senderId, `Admin removeu comando ${cmdName} de ${c.user_id}`);
      return replyFn(msg, `🛡️ *ADMIN:* O comando *${prefix}${cmdName}* foi removido da comunidade com sucesso.`);
    }

    case 'csub': {
      const isAdmin = await isGroupAdminOrBotOwner(msg, client, isAdminFn);
      if (!isAdmin) return replyFn(msg, '⛔ Acesso exclusivo aos administradores do grupo.');

      const cmdName = cleanCmdName(args[0]);
      const newContent = args.slice(1).join(' ').trim();
      if (!cmdName || !newContent) return replyFn(msg, `Uso: *${prefix}csub <nome> <novo_conteudo>*`);

      const c = db.getUserCustomCommand(groupId, cmdName);
      if (!c) return replyFn(msg, `❌ O comando *${prefix}${cmdName}* não foi encontrado.`);

      db.updateUserCustomCommand(groupId, cmdName, { content: newContent, type: 'text' });
      db.logIsekaiAudit(groupId, 'admin_sub_cmd', senderId, `Admin substituiu conteudo de ${cmdName}`);
      return replyFn(msg, `🛡️ *ADMIN:* O conteúdo de *${prefix}${cmdName}* foi substituído.`);
    }
  }

  return false;
}

async function tryExecuteUserCustomCommand(msg, client, isAdminFn, replyFn) {
  if (!msg.from.endsWith('@g.us')) return false;

  const rawText = String(msg.body || '').trim();
  if (!rawText.startsWith('!')) return false;

  const cmd = cleanCmdName(rawText.split(/\s+/)[0]);
  if (!cmd) return false;

  const groupId = msg.from;
  const userCmd = db.getUserCustomCommand(groupId, cmd);
  if (!userCmd) return false;

  const senderId = msg.author || msg.from;
  const isOwner = String(userCmd.user_id).replace(/\D/g, '') === String(senderId).replace(/\D/g, '');
  const isBotOwner = await isAdminFn(msg);

  // Se for privado e não for o criador nem o dono do bot, ignorar silenciosamente
  if (!userCmd.is_public && !isOwner && !isBotOwner) {
    return true; // comando consumido, sem permissão
  }

  // Executar conteúdo
  if (userCmd.type === 'sticker') {
    if (fs.existsSync(userCmd.content)) {
      try {
        const media = MessageMedia.fromFilePath(userCmd.content);
        await client.sendMessage(msg.from, media, { sendMediaAsSticker: true });
        return true;
      } catch (err) {
        console.error('[CC] Erro ao enviar sticker personalizado:', err);
      }
    }
  }

  // Enviar texto/emoji
  await replyFn(msg, userCmd.content);
  return true;
}

module.exports = {
  handleUserCommands,
  tryExecuteUserCustomCommand,
  isGroupAdminOrBotOwner
};
