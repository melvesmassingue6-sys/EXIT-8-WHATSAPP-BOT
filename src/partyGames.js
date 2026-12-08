'use strict';

const {
  QUEM_E_MAIS_PROVAVEL,
  VERDADE_OU_DESAFIO,
  PALAVRAS_PROIBIDAS,
  TEMAS_IMPOSTOR,
  RESPONDE_PRIMEIRO_QUESTOES,
  MAFIA_CONFIG
} = require('./partyGamesData');

// =====================================================================
// MOTOR MULTIPLAYER DE JOGOS COLETIVOS DO EXIT 8
// =====================================================================

function cleanId(id) {
  if (!id) return '';
  const s = String(id).trim();
  const withoutDomain = s.replace(/@.*$/, '');
  const digits = withoutDomain.replace(/\D/g, '');
  return digits.length >= 6 ? digits : withoutDomain;
}

function normalizeText(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function shuffle(array) {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

class PartyGameManager {
  constructor(client, store, prefix = '!') {
    this.client = client;
    this.db = store;
    this.prefix = prefix;
    this.matches = new Map(); // groupId -> matchState
  }

  hasActiveMatch(groupId) {
    const match = this.matches.get(groupId);
    return Boolean(match && !['FINISHED', 'CANCELLED'].includes(match.state));
  }

  getMatch(groupId) {
    return this.matches.get(groupId) || null;
  }

  // -------------------------------------------------------------------
  // CONTROLO DE LOBBY E PARTICIPANTES
  // -------------------------------------------------------------------
  createMatch(groupId, gameType, hostUser, options = {}) {
    if (this.hasActiveMatch(groupId)) {
      return { success: false, reason: 'already_running', currentMatch: this.matches.get(groupId) };
    }

    const hostId = cleanId(hostUser.id || hostUser);
    const hostName = hostUser.name || hostUser.pushname || `Jogador ${hostId.slice(-4)}`;

    const match = {
      id: `game_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      groupId,
      gameType,
      state: 'WAITING',
      hostId,
      hostName,
      createdAt: Date.now(),
      minPlayers: options.minPlayers || 3,
      maxPlayers: options.maxPlayers || 15,
      lobbySeconds: options.lobbySeconds || 45,
      lobbyExpiresAt: Date.now() + ((options.lobbySeconds || 45) * 1000),
      participants: new Map(),
      round: 0,
      maxRounds: options.maxRounds || 3,
      timers: {},
      gameData: {},
      history: [],
      rewardsDistributed: false
    };

    // Adiciona o host automaticamente
    match.participants.set(hostId, {
      id: hostId,
      rawId: hostUser.id || hostUser,
      name: hostName,
      score: 0,
      lives: options.initialLives || 3,
      role: null,
      isAlive: true,
      hasVoted: false,
      hasActed: false
    });

    this.matches.set(groupId, match);
    return { success: true, match };
  }

  joinMatch(groupId, user) {
    const match = this.matches.get(groupId);
    if (!match || match.state !== 'WAITING') {
      return { success: false, reason: 'no_waiting_lobby' };
    }

    const userId = cleanId(user.id || user);
    const userName = user.name || user.pushname || `Jogador ${userId.slice(-4)}`;

    if (match.participants.has(userId)) {
      return { success: false, reason: 'already_joined' };
    }

    if (match.participants.size >= match.maxPlayers) {
      return { success: false, reason: 'lobby_full', max: match.maxPlayers };
    }

    match.participants.set(userId, {
      id: userId,
      rawId: user.id || user,
      name: userName,
      score: 0,
      lives: 3,
      role: null,
      isAlive: true,
      hasVoted: false,
      hasActed: false
    });

    return {
      success: true,
      match,
      playerCount: match.participants.size,
      playerName: userName
    };
  }

  leaveMatch(groupId, userId) {
    const match = this.matches.get(groupId);
    if (!match) return { success: false, reason: 'no_match' };

    const cId = cleanId(userId);
    if (!match.participants.has(cId)) return { success: false, reason: 'not_in_match' };

    const removed = match.participants.get(cId);
    match.participants.delete(cId);

    // Se o lobby ficou com menos do mínimo ou sem ninguém
    if (match.state === 'WAITING' && match.participants.size === 0) {
      this.cancelMatch(groupId, 'Todos os jogadores saíram do lobby.');
      return { success: true, matchCancelled: true };
    }

    // Se estiver a meio do jogo, marca como morto/desistente
    if (match.state === 'PLAYING' || match.state === 'VOTING') {
      removed.isAlive = false;
      this.checkEndCondition(groupId);
    }

    return { success: true, removedName: removed.name, remaining: match.participants.size };
  }

  cancelMatch(groupId, reason = 'Partida cancelada.') {
    const match = this.matches.get(groupId);
    if (!match) return { success: false, reason: 'no_match' };

    this.clearMatchTimers(match);
    match.state = 'CANCELLED';
    this.matches.delete(groupId);

    return { success: true, reason };
  }

  clearMatchTimers(match) {
    if (!match || !match.timers) return;
    for (const key of Object.keys(match.timers)) {
      if (match.timers[key]) {
        clearTimeout(match.timers[key]);
        match.timers[key] = null;
      }
    }
  }

  async sendGroup(groupId, text) {
    try {
      if (this.client && typeof this.client.sendMessage === 'function') {
        return await this.client.sendMessage(groupId, text);
      }
    } catch (err) {
      console.error(`[PARTY_GAMES] Erro ao enviar mensagem para ${groupId}:`, err?.message || err);
    }
  }

  checkEndCondition(groupId) {
    const match = this.matches.get(groupId);
    if (!match) return;
    const rFn = match.replyFn || (async (t) => this.sendGroup(groupId, t));
    const alive = [...match.participants.values()].filter(p => p.isAlive);
    if (alive.length <= 1) {
      if (match.gameType === 'tod') {
        this.finishTod(groupId, rFn);
      } else if (match.gameType === 'proibida') {
        this.finishPalavraProibida(groupId, rFn, 'desistencia');
      } else if (match.gameType === 'mafia') {
        this.checkMafiaEndCondition(groupId, rFn);
      } else if (match.gameType === 'provavel') {
        this.finishQuemEProvavel(groupId, rFn);
      } else if (match.gameType === 'responde') {
        this.finishRespondePrimeiro(groupId, rFn);
      } else if (match.gameType === 'impostor') {
        this.cancelMatch(groupId, 'Jogadores insuficientes para continuar o Impostor.');
        rFn('🛑 *IMPOSTOR ENCERRADO:* Jogadores insuficientes após saída de participantes.');
      }
    }
  }

  getGameStatus(groupId) {
    const match = this.matches.get(groupId);
    if (!match) return 'Não há nenhum jogo ativo ou em preparação neste grupo.';

    const typeNames = {
      provavel: 'Quem é Mais Provável?',
      tod: 'Verdade ou Desafio',
      proibida: 'Palavra Proibida',
      impostor: 'O Impostor',
      responde: 'Responde Primeiro',
      mafia: 'Máfia no Grupo'
    };

    const stateNames = {
      WAITING: 'Aguardando Jogadores (Lobby)',
      PLAYING: 'Em Andamento',
      VOTING: 'Fase de Votação',
      FINISHED: 'Finalizado',
      CANCELLED: 'Cancelado'
    };

    const players = [...match.participants.values()].map((p, idx) => {
      const status = p.isAlive ? (p.lives ? `❤️ ${p.lives} vidas` : `⭐ ${p.score || 0} pts`) : '💀 Eliminado';
      return `${idx + 1}. *${p.name}* (${status})`;
    }).join('\n');

    return (
      `🎮 *STATUS DO JOGO COLETIVO*\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `🎲 Jogo: *${typeNames[match.gameType] || match.gameType}*\n` +
      `📊 Estado: *${stateNames[match.state] || match.state}*\n` +
      `👤 Host: *${match.hostName}*\n` +
      `🔄 Rodada: *${match.round}/${match.maxRounds || '-'}*\n` +
      `👥 Jogadores (${match.participants.size}/${match.maxPlayers}):\n${players || 'Nenhum'}`
    );
  }

  async startGame(groupId, actorId, isAdmin = false, replyFn = null) {
    const match = this.matches.get(groupId);
    if (!match) return { success: false, reason: 'no_match' };
    if (match.state !== 'WAITING') return { success: false, reason: 'not_in_lobby' };

    const cId = cleanId(actorId);
    if (cId !== match.hostId && !isAdmin) {
      return { success: false, reason: 'not_host_or_admin' };
    }

    if (match.participants.size < match.minPlayers) {
      return { success: false, reason: 'not_enough_players', min: match.minPlayers, current: match.participants.size };
    }

    if (match.timers.lobbyTimer) {
      clearTimeout(match.timers.lobbyTimer);
      match.timers.lobbyTimer = null;
    }

    const rFn = replyFn || match.replyFn || (async (t) => this.sendGroup(groupId, t));

    switch (match.gameType) {
      case 'provavel':
        await this.launchQuemEProvavelRound(groupId, rFn);
        break;
      case 'tod':
        await this.launchTodTurn(groupId, rFn);
        break;
      case 'proibida':
        await this.launchPalavraProibidaGame(groupId, rFn);
        break;
      case 'impostor':
        await this.launchImpostorGame(groupId, rFn);
        break;
      case 'responde':
        await this.launchRespondePrimeiroQuestion(groupId, rFn);
        break;
      case 'mafia':
        await this.launchMafiaGame(groupId, rFn);
        break;
    }
    return { success: true };
  }

  handleVote(groupId, voterId, targetIdentifier, replyFn = null) {
    const match = this.matches.get(groupId);
    if (!match) return { success: false, reason: 'no_match' };
    const rFn = replyFn || match.replyFn || (async (t) => this.sendGroup(groupId, t));

    if (match.gameType === 'provavel') {
      return this.handleQuemEProvavelVote(groupId, voterId, targetIdentifier, rFn);
    }
    if (match.gameType === 'impostor') {
      return this.handleImpostorVote(groupId, voterId, targetIdentifier, rFn);
    }
    if (match.gameType === 'mafia') {
      return this.handleMafiaVote(groupId, voterId, targetIdentifier, rFn);
    }
    return { success: false, reason: 'no_voting_game' };
  }

  // -------------------------------------------------------------------
  // ECONOMIA E PREMIAÇÕES
  // -------------------------------------------------------------------
  distributeRewards(match, winnerIds = [], winnerCoins = 200, participantCoins = 50, xpAmount = 25) {
    if (match.rewardsDistributed || !this.db) return;
    match.rewardsDistributed = true;

    // Apenas partidas com pelo menos 2 participantes reais distribuem moedas
    if (match.participants.size < 2) return;

    for (const [pId, player] of match.participants.entries()) {
      const isWinner = winnerIds.includes(pId);
      const coins = isWinner ? winnerCoins : participantCoins;
      const xp = isWinner ? xpAmount * 2 : xpAmount;

      try {
        this.db.ensureUser(pId, 0);
        this.db.addWallet(pId, coins);
        this.db.addXp(pId, xp);
        if (typeof this.db.recordLedger === 'function') {
          this.db.recordLedger(pId, 'GAME_REWARD', coins, `Recompensa de jogo: ${match.gameType} (${isWinner ? 'Vencedor' : 'Participação'})`);
        }
      } catch (err) {
        console.error(`[PARTY_GAMES] Erro ao creditar prémio para ${pId}:`, err);
      }
    }
  }

  // ===================================================================
  // JOGO 1: QUEM É MAIS PROVÁVEL? (!provavel)
  // ===================================================================
  async startQuemEProvavel(groupId, hostUser, replyFn) {
    const res = this.createMatch(groupId, 'provavel', hostUser, {
      minPlayers: 3,
      maxPlayers: 15,
      lobbySeconds: 40,
      maxRounds: 4
    });

    if (!res.success) {
      return replyFn(`⚠️ Já existe uma partida de *${res.currentMatch.gameType.toUpperCase()}* em andamento neste grupo.`);
    }

    const match = res.match;
    match.replyFn = replyFn;
    await replyFn(
      `🎲 *QUEM É MAIS PROVÁVEL? | INSCRIÇÕES ABERTAS!*\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `Votação em quem tem mais cara de fazer as maiores loucuras do grupo!\n\n` +
      `👤 Host: *${match.hostName}*\n` +
      `👥 Mínimo de jogadores: *${match.minPlayers}*\n` +
      `⏱️ Tempo de inscrição: *${match.lobbySeconds} segundos*\n\n` +
      `👉 Para entrar, digita: *${this.prefix}entrar*\n` +
      `💡 O host ou admin pode iniciar antes com *${this.prefix}iniciarjogo*`
    );

    match.timers.lobbyTimer = setTimeout(() => {
      this.launchQuemEProvavelRound(groupId, replyFn);
    }, match.lobbySeconds * 1000);
  }

  async launchQuemEProvavelRound(groupId, replyFn) {
    const match = this.matches.get(groupId);
    if (!match || match.state === 'CANCELLED') return;

    if (match.participants.size < match.minPlayers) {
      this.cancelMatch(groupId);
      return replyFn(
        `❌ *PARTIDA CANCELADA*\nNão houve jogadores suficientes para iniciar *Quem é Mais Provável?* (Mínimo: ${match.minPlayers} participantes).`
      );
    }

    match.state = 'PLAYING';
    match.round += 1;

    if (match.round > match.maxRounds) {
      return this.finishQuemEProvavel(groupId, replyFn);
    }

    // Sorteia pergunta sem repetir as usadas
    const available = QUEM_E_MAIS_PROVAVEL.filter(q => !match.history.includes(q.question));
    const pool = available.length ? available : QUEM_E_MAIS_PROVAVEL;
    const item = pool[Math.floor(Math.random() * pool.length)];
    match.history.push(item.question);

    match.gameData.currentQuestion = item.question;
    match.gameData.currentCategory = item.category;
    match.gameData.votes = new Map(); // voterId -> targetId

    // Reseta flags de voto
    for (const p of match.participants.values()) {
      p.hasVoted = false;
    }

    const participantsList = [...match.participants.values()]
      .map((p, i) => `${i + 1}. *${p.name}* (\`@${p.id}\`)`)
      .join('\n');

    await replyFn(
      `🎯 *QUEM É MAIS PROVÁVEL? — RODADA ${match.round}/${match.maxRounds}*\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `📂 Categoria: *${item.category}*\n\n` +
      `❓ *${item.question}*\n\n` +
      `👥 *CANDIDATOS:*\n${participantsList}\n\n` +
      `👉 *Como votar:* Digita *${this.prefix}votar @pessoa* ou *${this.prefix}votar <número>*\n` +
      `⏱️ Tens *30 segundos* para votar!`
    );

    match.timers.roundTimer = setTimeout(() => {
      this.resolveQuemEProvavelVotes(groupId, replyFn);
    }, 30000);
  }

  handleQuemEProvavelVote(groupId, voterId, targetIdentifier, replyFn) {
    const match = this.matches.get(groupId);
    if (!match || match.gameType !== 'provavel' || match.state !== 'PLAYING') {
      return { success: false, reason: 'not_voting_phase' };
    }

    const vId = cleanId(voterId);
    if (!match.participants.has(vId)) {
      return { success: false, reason: 'not_a_participant' };
    }

    const voter = match.participants.get(vId);
    if (voter.hasVoted) {
      return { success: false, reason: 'already_voted' };
    }

    // Resolução do target (por número 1..N ou por JID)
    const participantsArr = [...match.participants.values()];
    let target = null;

    const num = parseInt(targetIdentifier, 10);
    if (!isNaN(num) && num >= 1 && num <= participantsArr.length) {
      target = participantsArr[num - 1];
    } else {
      const targetClean = cleanId(targetIdentifier);
      target = match.participants.get(targetClean);
    }

    if (!target) {
      return { success: false, reason: 'target_not_found' };
    }

    match.gameData.votes.set(vId, target.id);
    voter.hasVoted = true;

    // Se todos já votaram, adianta a resolução
    if (match.gameData.votes.size >= match.participants.size) {
      if (match.timers.roundTimer) clearTimeout(match.timers.roundTimer);
      this.resolveQuemEProvavelVotes(groupId, replyFn);
    }

    return { success: true, targetName: target.name, voterName: voter.name };
  }

  async resolveQuemEProvavelVotes(groupId, replyFn) {
    const match = this.matches.get(groupId);
    if (!match || match.gameType !== 'provavel' || match.state !== 'PLAYING') return;
    match.state = 'RESOLVING';

    const votesCount = new Map();
    for (const targetId of match.gameData.votes.values()) {
      votesCount.set(targetId, (votesCount.get(targetId) || 0) + 1);
    }

    let topVotes = 0;
    let topTargetId = null;
    for (const [tId, count] of votesCount.entries()) {
      if (count > topVotes) {
        topVotes = count;
        topTargetId = tId;
      }
    }

    let verdict = '';
    if (topTargetId && topVotes > 0) {
      const chosen = match.participants.get(topTargetId);
      chosen.score = (chosen.score || 0) + 1;
      verdict = `🏆 O grupo decidiu com *${topVotes} voto(s)* que:\n👉 *${chosen.name}* é a pessoa mais provável!\n_"Não adianta negar, a maioria falou!"_ 😂`;
    } else {
      verdict = '⚖️ Ninguém votou a tempo nesta rodada! Ficou o mistério no ar...';
    }

    await replyFn(
      `📊 *RESULTADO DA RODADA ${match.round}*\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `${verdict}\n\n` +
      `⏳ Próxima rodada em 5 segundos...`
    );

    match.timers.nextTimer = setTimeout(() => {
      this.launchQuemEProvavelRound(groupId, replyFn);
    }, 5000);
  }

  async finishQuemEProvavel(groupId, replyFn) {
    const match = this.matches.get(groupId);
    if (!match) return;

    match.state = 'FINISHED';
    const ranking = [...match.participants.values()].sort((a, b) => b.score - a.score);
    const winner = ranking[0];

    const podium = ranking.map((p, i) => {
      const medals = ['🥇', '🥈', '🥉'];
      const badge = medals[i] || '▪️';
      return `${badge} *${p.name}*: ${p.score} título(s) mais provável`;
    }).join('\n');

    this.distributeRewards(match, [winner?.id], 200, 60, 25);

    await replyFn(
      `🎉 *FIM DE JOGO: QUEM É MAIS PROVÁVEL?* 🎉\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `👑 *O Mais Provável de Todos:* *${winner ? winner.name : 'Nenhum'}*!\n\n` +
      `📋 *QUADRO DE HONRA DO GRUPO:*\n` +
      `${podium}\n\n` +
      `💰 Recompensas creditadas na carteira (+Moedas e +XP)!`
    );

    this.clearMatchTimers(match);
    this.matches.delete(groupId);
  }

  // ===================================================================
  // JOGO 2: VERDADE OU DESAFIO MULTIPLAYER (!tod)
  // ===================================================================
  async startVerdadeOuDesafio(groupId, hostUser, replyFn) {
    const res = this.createMatch(groupId, 'tod', hostUser, {
      minPlayers: 2,
      maxPlayers: 12,
      lobbySeconds: 35,
      maxRounds: 5
    });

    if (!res.success) {
      return replyFn(`⚠️ Já existe uma partida de *${res.currentMatch.gameType.toUpperCase()}* em andamento neste grupo.`);
    }

    const match = res.match;
    match.replyFn = replyFn;
    await replyFn(
      `🍾 *VERDADE OU DESAFIO MULTIPLAYER | LOBBY!* 🍾\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `A clássica garrafa virtual com rodadas, vidas e desafios!\n\n` +
      `👤 Host: *${match.hostName}*\n` +
      `⏱️ Inscrições: *${match.lobbySeconds}s* | Digitem: *${this.prefix}entrar*`
    );

    match.timers.lobbyTimer = setTimeout(() => {
      this.launchTodTurn(groupId, replyFn);
    }, match.lobbySeconds * 1000);
  }

  async launchTodTurn(groupId, replyFn) {
    const match = this.matches.get(groupId);
    if (!match || match.state === 'CANCELLED') return;

    if (match.participants.size < match.minPlayers) {
      this.cancelMatch(groupId);
      return replyFn(`❌ Partida cancelada. São necessários pelo menos ${match.minPlayers} jogadores.`);
    }

    match.state = 'PLAYING';
    match.round += 1;

    const alivePlayers = [...match.participants.values()].filter(p => p.isAlive);
    if (alivePlayers.length <= 1) {
      return this.finishTod(groupId, replyFn);
    }

    // Gira a garrafa para escolher um jogador
    const target = alivePlayers[Math.floor(Math.random() * alivePlayers.length)];
    match.gameData.currentPlayerId = target.id;
    match.gameData.hasChosen = false;
    match.gameData.currentMission = null;

    await replyFn(
      `🍾 *A GARRAFA GIROU... E PAROU EM:* @${target.id} (*${target.name}*)! 🎯\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `Tens *25 segundos* para escolher:\n` +
      `👉 *${this.prefix}verdade* [facil|medio|dificil]\n` +
      `👉 *${this.prefix}desafio* [facil|medio|dificil]`
    );

    match.timers.roundTimer = setTimeout(() => {
      this.handleTodInaction(groupId, replyFn);
    }, 25000);
  }

  handleTodChoice(groupId, userId, choice, level = 'medio', replyFn) {
    const match = this.matches.get(groupId);
    if (!match || match.gameType !== 'tod' || match.state !== 'PLAYING') {
      return { success: false, reason: 'not_in_tod' };
    }

    const cId = cleanId(userId);
    if (match.gameData.currentPlayerId !== cId) {
      return { success: false, reason: 'not_your_turn' };
    }

    if (match.gameData.hasChosen) {
      return { success: false, reason: 'already_chosen' };
    }

    if (match.timers.roundTimer) clearTimeout(match.timers.roundTimer);
    match.gameData.hasChosen = true;

    const lvl = ['facil', 'medio', 'dificil'].includes(level) ? level : 'medio';
    const isTruth = choice.startsWith('verdade');
    const bank = isTruth ? VERDADE_OU_DESAFIO.verdades[lvl] : VERDADE_OU_DESAFIO.desafios[lvl];
    const mission = bank[Math.floor(Math.random() * bank.length)];
    match.gameData.currentMission = mission;
    match.gameData.missionType = isTruth ? 'VERDADE' : 'DESAFIO';

    replyFn(
      `📜 *${isTruth ? 'VERDADE' : 'DESAFIO'} [Nível ${lvl.toUpperCase()}] PARA @${cId}:*\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `👉 *${mission}*\n\n` +
      `Cumpre e envia *${this.prefix}feito* para ganhar pontos (+50 🪙),\nou envia *${this.prefix}arregar* para passar e perder 1 vida!`
    );

    match.timers.roundTimer = setTimeout(() => {
      this.handleTodInaction(groupId, replyFn);
    }, 60000);

    return { success: true };
  }

  handleTodComplete(groupId, userId, success, replyFn) {
    const match = this.matches.get(groupId);
    if (!match || match.gameType !== 'tod') return;

    const cId = cleanId(userId);
    if (match.gameData.currentPlayerId !== cId) return;

    if (match.timers.roundTimer) clearTimeout(match.timers.roundTimer);
    const player = match.participants.get(cId);

    if (success) {
      player.score += 10;
      replyFn(`✅ *DESAFIO CUMPRIDO COM SUCESSO!* @${cId} ganhou +10 pontos e moral no grupo! 👏`);
    } else {
      player.lives -= 1;
      const dead = player.lives <= 0;
      if (dead) player.isAlive = false;
      replyFn(`🐔 *ARREGOU!* @${cId} amarelou e perdeu 1 vida! (Vidas restantes: ${player.lives}) ${dead ? '☠️ Eliminado!' : ''}`);
    }

    setTimeout(() => {
      this.launchTodTurn(groupId, replyFn);
    }, 4000);
  }

  handleTodInaction(groupId, replyFn) {
    const match = this.matches.get(groupId);
    if (!match || match.gameType !== 'tod') return;

    const cId = match.gameData.currentPlayerId;
    const player = match.participants.get(cId);
    if (player) {
      player.lives -= 1;
      if (player.lives <= 0) player.isAlive = false;
      replyFn(`⏳ *TEMPO ESGOTADO!* @${cId} não respondeu e perdeu 1 vida por inatividade!`);
    }

    setTimeout(() => {
      this.launchTodTurn(groupId, replyFn);
    }, 4000);
  }

  async finishTod(groupId, replyFn) {
    const match = this.matches.get(groupId);
    if (!match) return;

    match.state = 'FINISHED';
    const ranking = [...match.participants.values()].sort((a, b) => b.score - a.score || b.lives - a.lives);
    const winner = ranking[0];

    this.distributeRewards(match, [winner?.id], 250, 75, 30);

    await replyFn(
      `🎉 *FIM DA PARTIDA DE VERDADE OU DESAFIO!* 🍾\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `👑 *Vencedor Corajoso:* *${winner ? winner.name : 'Nenhum'}* (${winner?.score || 0} pts)!\n` +
      `💰 Recompensas enviadas para todos os corajosos participantes!`
    );

    this.clearMatchTimers(match);
    this.matches.delete(groupId);
  }

  // ===================================================================
  // JOGO 3: PALAVRA PROIBIDA (!proibida)
  // ===================================================================
  async startPalavraProibida(groupId, hostUser, replyFn) {
    const res = this.createMatch(groupId, 'proibida', hostUser, {
      minPlayers: 2,
      maxPlayers: 20,
      lobbySeconds: 30,
      initialLives: 3
    });

    if (!res.success) {
      return replyFn(`⚠️ Já existe uma partida de *${res.currentMatch.gameType.toUpperCase()}* em andamento neste grupo.`);
    }

    const match = res.match;
    match.replyFn = replyFn;
    await replyFn(
      `🤐 *PALAVRA PROIBIDA | INSCRIÇÕES ABERTAS!* 🤐\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `O bot escolherá uma palavra do cotidiano. Quem a disser no chat perde vidas!\n` +
      `❤️ Cada jogador começa com *3 vidas*.\n\n` +
      `⏱️ Tempo para entrar: *${match.lobbySeconds} segundos*\n` +
      `👉 Digita: *${this.prefix}entrar* para jogar!`
    );

    match.timers.lobbyTimer = setTimeout(() => {
      this.launchPalavraProibidaGame(groupId, replyFn);
    }, match.lobbySeconds * 1000);
  }

  async launchPalavraProibidaGame(groupId, replyFn) {
    const match = this.matches.get(groupId);
    if (!match || match.state === 'CANCELLED') return;

    if (match.participants.size < match.minPlayers) {
      this.cancelMatch(groupId);
      return replyFn(`❌ Partida cancelada. São necessários pelo menos ${match.minPlayers} participantes.`);
    }

    match.state = 'PLAYING';

    // Sorteia tema e palavra proibida
    const themeObj = PALAVRAS_PROIBIDAS[Math.floor(Math.random() * PALAVRAS_PROIBIDAS.length)];
    const forbiddenWord = themeObj.words[Math.floor(Math.random() * themeObj.words.length)];

    match.gameData.forbiddenWord = forbiddenWord;
    match.gameData.theme = themeObj.theme;
    match.gameData.durationSeconds = 120; // 2 minutos de conversa
    match.gameData.regex = new RegExp(`\\b${normalizeText(forbiddenWord)}\\b`, 'i');

    await replyFn(
      `🚨 *PALAVRA PROIBIDA ATIVADA! O JOGO COMEÇOU!* 🚨\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `Tema Secreto: *${themeObj.theme}*\n` +
      `⚠️ A palavra proibida é: *"${forbiddenWord.toUpperCase()}"*!\n\n` +
      `Conversem normalmente no grupo, mas *NUNCA* digitem essa palavra!\n` +
      `Quem escrever perde 1 vida imediatamente!\n` +
      `⏱️ Duração: *2 minutos* de sobrevivência!`
    );

    match.timers.gameTimer = setTimeout(() => {
      this.finishPalavraProibida(groupId, replyFn, 'tempo_esgotado');
    }, match.gameData.durationSeconds * 1000);
  }

  checkMessagePalavraProibida(groupId, senderId, text, replyFn) {
    const match = this.matches.get(groupId);
    if (!match || match.gameType !== 'proibida' || match.state !== 'PLAYING') return;

    const cId = cleanId(senderId);
    if (!match.participants.has(cId)) return;

    const player = match.participants.get(cId);
    if (!player.isAlive) return;

    const cleanMsg = normalizeText(text);
    if (match.gameData.regex && match.gameData.regex.test(cleanMsg)) {
      player.lives -= 1;
      if (player.lives <= 0) {
        player.isAlive = false;
        replyFn(`💥 *ELIMINADO!* @${cId} disse a palavra proibida "*${match.gameData.forbiddenWord}*" e perdeu a última vida! ☠️`);
      } else {
        replyFn(`🚨 *OPSS!* @${cId} falou a palavra proibida "*${match.gameData.forbiddenWord}*"! Restam-lhe apenas *${player.lives} vida(s)*! ❤️`);
      }

      // Se restar apenas 1 vivo
      const alive = [...match.participants.values()].filter(p => p.isAlive);
      if (alive.length <= 1) {
        if (match.timers.gameTimer) clearTimeout(match.timers.gameTimer);
        this.finishPalavraProibida(groupId, replyFn, 'ultimo_sobrevivente');
      }
    }
  }

  async finishPalavraProibida(groupId, replyFn, reason) {
    const match = this.matches.get(groupId);
    if (!match || match.state === 'FINISHED' || match.state === 'CANCELLED') return;

    match.state = 'FINISHED';
    const alive = [...match.participants.values()].filter(p => p.isAlive);

    let winnerNames = '';
    const winnerIds = alive.map(p => p.id);
    if (alive.length > 0) {
      winnerNames = alive.map(p => `👑 *${p.name}* (${p.lives} vidas)`).join('\n');
    } else {
      winnerNames = 'Nenhum sobrevivente! Todos caíram na armadilha.';
    }

    this.distributeRewards(match, winnerIds, 300, 75, 30);

    await replyFn(
      `🏁 *FIM DA PALAVRA PROIBIDA!* 🏁\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `A palavra era: *"${match.gameData.forbiddenWord.toUpperCase()}"*!\n\n` +
      `🏆 *Sobreviventes Vencedores:*\n${winnerNames}\n\n` +
      `💰 Recompensas distribuídas para todos os participantes!`
    );

    this.clearMatchTimers(match);
    this.matches.delete(groupId);
  }

  // ===================================================================
  // JOGO 4: O IMPOSTOR (!impostor)
  // ===================================================================
  async startImpostor(groupId, hostUser, replyFn) {
    const res = this.createMatch(groupId, 'impostor', hostUser, {
      minPlayers: 4,
      maxPlayers: 12,
      lobbySeconds: 45
    });

    if (!res.success) {
      return replyFn(`⚠️ Já existe uma partida de *${res.currentMatch.gameType.toUpperCase()}* em andamento neste grupo.`);
    }

    const match = res.match;
    match.replyFn = replyFn;
    await replyFn(
      `🕵️‍♂️ *O IMPOSTOR | LOBBY DE INSCRIÇÕES!* 🕵️‍♂️\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `Todos recebem uma palavra secreta no privado... exceto o IMPOSTOR!\n` +
      `Dêem pistas curtas, descubram quem está a mentir e votem para expulsá-lo!\n\n` +
      `👥 Mínimo de jogadores: *${match.minPlayers}*\n` +
      `⏱️ Tempo para entrar: *${match.lobbySeconds} segundos*\n` +
      `👉 Digita: *${this.prefix}entrar* para participar!`
    );

    match.timers.lobbyTimer = setTimeout(() => {
      this.launchImpostorGame(groupId, replyFn);
    }, match.lobbySeconds * 1000);
  }

  async launchImpostorGame(groupId, replyFn) {
    const match = this.matches.get(groupId);
    if (!match || match.state === 'CANCELLED') return;

    if (match.participants.size < match.minPlayers) {
      this.cancelMatch(groupId);
      return replyFn(`❌ Partida de Impostor cancelada. Mínimo de ${match.minPlayers} participantes necessário.`);
    }

    match.state = 'PLAYING';

    // Sorteia tema e palavra
    const themeItem = TEMAS_IMPOSTOR[Math.floor(Math.random() * TEMAS_IMPOSTOR.length)];
    const playersList = shuffle([...match.participants.values()]);

    // 1 impostor para até 6 jogadores; 2 impostores para 7+
    const impostorCount = playersList.length >= 7 ? 2 : 1;
    const impostors = playersList.slice(0, impostorCount);
    const impostorIds = impostors.map(p => p.id);

    match.gameData.secretWord = themeItem.normal;
    match.gameData.theme = themeItem.theme;
    match.gameData.impostorIds = impostorIds;
    match.gameData.clues = new Map(); // pId -> clueText
    match.gameData.votes = new Map(); // voterId -> targetId

    // Notificar secretamente no privado
    for (const player of playersList) {
      const isImpostor = impostorIds.includes(player.id);
      player.role = isImpostor ? 'IMPOSTOR' : 'CIDADÃO';

      const privateMsg = isImpostor
        ? `🤫 *TU ÉS O IMPOSTOR!* 🕵️‍♂️\nTema da Rodada: *${themeItem.theme}*\nTu NÃO sabes a palavra secreta! Presta atenção às pistas dos outros e finge que sabes tudo sem seres apanhado!`
        : `🔑 *A TUA PALAVRA SECRETA É:* *${themeItem.normal.toUpperCase()}* 🤫\nTema: *${themeItem.theme}*\nDá uma pista curta sem entregar a palavra ao impostor!`;

      // Tenta enviar mensagem privada
      try {
        const targetJid = player.rawId || `${player.id}@c.us`;
        await this.client.sendMessage(targetJid, privateMsg);
      } catch (err) {
        console.warn(`[IMPOSTOR] Não foi possível enviar PV para ${player.id}:`, err.message);
        await replyFn(`⚠️ @${player.id}, envia uma mensagem no privado do bot para receberes a tua função sem a revelar aqui!`);
      }
    }

    await replyFn(
      `🤫 *AS IDENTIDADES FORAM DISTRIBUÍDAS NO PRIVADO!* 🕵️‍♂️\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `Tema da Rodada: *${themeItem.theme}*\n` +
      `Total de Impostores infiltrados: *${impostorCount}*\n\n` +
      `🗣️ *FASE DE PISTAS:*\nCada jogador deve enviar uma palavra ou pista no grupo com:\n` +
      `👉 *${this.prefix}pista <tua pista>*\n` +
      `⏱️ Têm *60 segundos* para enviar as pistas!`
    );

    match.timers.cluesTimer = setTimeout(() => {
      this.launchImpostorVoting(groupId, replyFn);
    }, 60000);
  }

  handleImpostorClue(groupId, userId, clueText, replyFn) {
    const match = this.matches.get(groupId);
    if (!match || match.gameType !== 'impostor' || match.state !== 'PLAYING') {
      return { success: false, reason: 'not_clue_phase' };
    }

    const cId = cleanId(userId);
    if (!match.participants.has(cId)) return { success: false, reason: 'not_in_game' };

    if (match.gameData.clues.has(cId)) return { success: false, reason: 'already_sent_clue' };
    match.gameData.clues.set(cId, String(clueText || '').trim());
    replyFn(`💡 @${cId} enviou a sua pista!`);

    // Se todos deram pista, avança logo
    if (match.gameData.clues.size >= match.participants.size) {
      if (match.timers.cluesTimer) clearTimeout(match.timers.cluesTimer);
      this.launchImpostorVoting(groupId, replyFn);
    }

    return { success: true };
  }

  async launchImpostorVoting(groupId, replyFn) {
    const match = this.matches.get(groupId);
    if (!match || match.gameType !== 'impostor' || match.state !== 'PLAYING') return;

    match.state = 'VOTING';

    const cluesSummary = [...match.participants.values()].map((p, i) => {
      const clue = match.gameData.clues.get(p.id) || '_(Não enviou pista)_';
      return `${i + 1}. *${p.name}* (\`@${p.id}\`): "${clue}"`;
    }).join('\n');

    await replyFn(
      `🗳️ *FASE DE VOTAÇÃO: QUEM É O IMPOSTOR?* 🕵️‍♂️\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `📜 *PISTAS DOS JOGADORES:*\n${cluesSummary}\n\n` +
      `Votem no suspeito com: *${this.prefix}votar @suspeito* ou *${this.prefix}votar <número>*\n` +
      `⏱️ Têm *35 segundos* para votar!`
    );

    match.timers.voteTimer = setTimeout(() => {
      this.resolveImpostorVotes(groupId, replyFn);
    }, 35000);
  }

  handleImpostorVote(groupId, voterId, targetIdentifier, replyFn) {
    const match = this.matches.get(groupId);
    if (!match || match.gameType !== 'impostor' || match.state !== 'VOTING') {
      return { success: false, reason: 'not_voting_phase' };
    }

    const vId = cleanId(voterId);
    if (!match.participants.has(vId)) return { success: false, reason: 'not_in_game' };

    const voter = match.participants.get(vId);
    if (voter.hasVoted) return { success: false, reason: 'already_voted' };

    const participantsArr = [...match.participants.values()];
    let target = null;
    const num = parseInt(targetIdentifier, 10);
    if (!isNaN(num) && num >= 1 && num <= participantsArr.length) {
      target = participantsArr[num - 1];
    } else {
      target = match.participants.get(cleanId(targetIdentifier));
    }

    if (!target) return { success: false, reason: 'target_not_found' };

    match.gameData.votes.set(vId, target.id);
    voter.hasVoted = true;

    if (match.gameData.votes.size >= match.participants.size) {
      if (match.timers.voteTimer) clearTimeout(match.timers.voteTimer);
      this.resolveImpostorVotes(groupId, replyFn);
    }

    return { success: true, targetName: target.name };
  }

  async resolveImpostorVotes(groupId, replyFn) {
    const match = this.matches.get(groupId);
    if (!match || match.gameType !== 'impostor' || match.state !== 'VOTING') return;

    match.state = 'FINISHED';

    const votesCount = new Map();
    for (const tId of match.gameData.votes.values()) {
      votesCount.set(tId, (votesCount.get(tId) || 0) + 1);
    }

    let topVotes = 0;
    let ejectedId = null;
    for (const [tId, count] of votesCount.entries()) {
      if (count > topVotes) {
        topVotes = count;
        ejectedId = tId;
      }
    }

    const impostorNames = match.gameData.impostorIds
      .map(id => match.participants.get(id)?.name || id)
      .join(', ');

    let resultMsg = '';
    const isImpostorCaught = match.gameData.impostorIds.includes(ejectedId);

    if (isImpostorCaught) {
      const ejected = match.participants.get(ejectedId);
      resultMsg = `🎉 *VITÓRIA DOS CIDADÃOS!*\nO grupo ejetou *${ejected?.name}* que era realmente o *IMPOSTOR*!\nA palavra secreta era: *${match.gameData.secretWord}*!`;
      const citizens = [...match.participants.values()].filter(p => !match.gameData.impostorIds.includes(p.id)).map(p => p.id);
      this.distributeRewards(match, citizens, 450, 100, 40);
    } else {
      const innocent = match.participants.get(ejectedId);
      resultMsg = `😈 *VITÓRIA DO(S) IMPOSTOR(ES)!*\nO grupo ejetou erroneamente o inocente *${innocent?.name || 'Ninguém'}*!\nOs verdadeiros impostores eram: *${impostorNames}*!\nA palavra secreta era: *${match.gameData.secretWord}*!`;
      this.distributeRewards(match, match.gameData.impostorIds, 500, 100, 45);
    }

    await replyFn(
      `⚖️ *VEREDITO FINAL DO IMPOSTOR:*\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `${resultMsg}\n\n` +
      `💰 Recompensas atribuídas com sucesso aos vencedores!`
    );

    this.clearMatchTimers(match);
    this.matches.delete(groupId);
  }

  // ===================================================================
  // JOGO 5: RESPONDE PRIMEIRO (!primeiro)
  // ===================================================================
  async startRespondePrimeiro(groupId, hostUser, replyFn) {
    const res = this.createMatch(groupId, 'responde', hostUser, {
      minPlayers: 1, // pode ser jogado por qualquer um no grupo
      maxPlayers: 30,
      maxRounds: 4
    });

    if (!res.success) {
      return replyFn(`⚠️ Já existe uma partida em andamento neste grupo.`);
    }

    const match = res.match;
    match.replyFn = replyFn;
    match.state = 'PLAYING';

    await replyFn(
      `⚡ *RESPONDE PRIMEIRO | DESAFIO DE REFLEXO!* ⚡\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `O bot lançará enigmas e perguntas rápidas no grupo.\n` +
      `O primeiro a enviar a resposta correta ganha a rodada!\n\n` +
      `⏱️ *${match.maxRounds} rodadas seguidas*! Começa em 5 segundos...`
    );

    match.timers.nextTimer = setTimeout(() => {
      this.launchRespondePrimeiroQuestion(groupId, replyFn);
    }, 5000);
  }

  async launchRespondePrimeiroQuestion(groupId, replyFn) {
    const match = this.matches.get(groupId);
    if (!match || match.state === 'CANCELLED') return;

    match.round += 1;
    if (match.round > match.maxRounds) {
      return this.finishRespondePrimeiro(groupId, replyFn);
    }

    const available = RESPONDE_PRIMEIRO_QUESTOES.filter(q => !match.history.includes(q.question));
    const pool = available.length ? available : RESPONDE_PRIMEIRO_QUESTOES;
    const item = pool[Math.floor(Math.random() * pool.length)];
    match.history.push(item.question);

    match.gameData.currentQuestion = item;
    match.gameData.roundSolved = false;

    await replyFn(
      `❓ *RODADA ${match.round}/${match.maxRounds} — [${item.category}]*\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `👉 *${item.question}*\n\n` +
      `💡 Dica: ${item.hint}\n` +
      `⏱️ Têm *25 segundos*! Responde no chat com *!r <resposta>* ou escreve direto!`
    );

    match.timers.roundTimer = setTimeout(() => {
      if (!match.gameData.roundSolved) {
        match.gameData.roundSolved = true;
        replyFn(`⏳ *TEMPO ESGOTADO!* Ninguém acertou a tempo! A resposta correta era: *"${item.answers[0]}"*!`);
        match.timers.nextTimer = setTimeout(() => this.launchRespondePrimeiroQuestion(groupId, replyFn), 4000);
      }
    }, 25000);
  }

  checkRespondePrimeiroAnswer(groupId, senderId, senderName, text, replyFn) {
    const match = this.matches.get(groupId);
    if (!match || match.gameType !== 'responde' || match.state !== 'PLAYING') return false;

    if (!match.gameData.currentQuestion || match.gameData.roundSolved) return false;

    let raw = String(text || '').trim();
    if (raw.toLowerCase().startsWith('!r ')) raw = raw.slice(3).trim();
    else if (raw.toLowerCase().startsWith('!resposta ')) raw = raw.slice(10).trim();

    const cleanInput = normalizeText(raw);
    if (!cleanInput) return false;

    const validAnswers = match.gameData.currentQuestion.answers.map(normalizeText);

    if (validAnswers.some(ans => cleanInput === ans || cleanInput.includes(ans) || (cleanInput.length >= 3 && ans.includes(cleanInput)))) {
      match.gameData.roundSolved = true;
      if (match.timers.roundTimer) clearTimeout(match.timers.roundTimer);

      const cId = cleanId(senderId);
      if (!match.participants.has(cId)) {
        match.participants.set(cId, { id: cId, name: senderName, score: 0 });
      }
      const player = match.participants.get(cId);
      player.score = (player.score || 0) + 1;

      replyFn(`🎯 *PONTO PARA @${cId}!* Resposta correta: *"${match.gameData.currentQuestion.answers[0]}"*! (+1 ponto) 👏`);

      match.timers.nextTimer = setTimeout(() => {
        this.launchRespondePrimeiroQuestion(groupId, replyFn);
      }, 3500);

      return true;
    }

    return false;
  }

  async finishRespondePrimeiro(groupId, replyFn) {
    const match = this.matches.get(groupId);
    if (!match) return;

    match.state = 'FINISHED';
    const ranking = [...match.participants.values()].sort((a, b) => b.score - a.score);
    const winner = ranking[0];

    const podium = ranking.map((p, i) => {
      const medals = ['🥇', '🥈', '🥉'];
      return `${medals[i] || '▪️'} *${p.name}*: ${p.score} acerto(s)`;
    }).join('\n');

    this.distributeRewards(match, [winner?.id], 300, 60, 30);

    await replyFn(
      `🏁 *FIM DO RESPONDE PRIMEIRO!* ⚡\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `👑 *Vencedor Mais Rápido:* *${winner ? winner.name : 'Ninguém'}*!\n\n` +
      `🏆 *PODIUM:*\n${podium || 'Nenhum acerto registado.'}\n\n` +
      `💰 Recompensas creditadas na carteira!`
    );

    this.clearMatchTimers(match);
    this.matches.delete(groupId);
  }

  // ===================================================================
  // JOGO 6: MÁFIA NO GRUPO (!mafia)
  // ===================================================================
  async startMafia(groupId, hostUser, replyFn) {
    const res = this.createMatch(groupId, 'mafia', hostUser, {
      minPlayers: 4,
      maxPlayers: 12,
      lobbySeconds: 50
    });

    if (!res.success) {
      return replyFn(`⚠️ Já existe uma partida em andamento neste grupo.`);
    }

    const match = res.match;
    match.replyFn = replyFn;
    await replyFn(
      `🔫 *MÁFIA NO GRUPO | INSCRIÇÕES ABERTAS!* 🔫\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `Jogo clássico de dedução social e papéis secretos!\n` +
      `Papéis: *Mafioso*, *Detetive*, *Médico* e *Cidadãos*.\n\n` +
      `👥 Mínimo: *${match.minPlayers} jogadores*\n` +
      `⏱️ Tempo para entrar: *${match.lobbySeconds} segundos*\n` +
      `👉 Digita: *${this.prefix}entrar* para participar!`
    );

    match.timers.lobbyTimer = setTimeout(() => {
      this.launchMafiaGame(groupId, replyFn);
    }, match.lobbySeconds * 1000);
  }

  async launchMafiaGame(groupId, replyFn) {
    const match = this.matches.get(groupId);
    if (!match || match.state === 'CANCELLED') return;

    if (match.participants.size < match.minPlayers) {
      this.cancelMatch(groupId);
      return replyFn(`❌ Partida de Máfia cancelada por falta de jogadores (mínimo: ${match.minPlayers}).`);
    }

    match.state = 'PLAYING';
    const players = shuffle([...match.participants.values()]);

    // Distribuição equilibrada: 1 Mafioso para até 5; 2 Mafiosos para 6+
    const mafiaCount = players.length >= 6 ? 2 : 1;
    let idx = 0;

    for (let i = 0; i < mafiaCount; i++) {
      players[idx++].role = 'MAFIA';
    }
    players[idx++].role = 'DETECTIVE';
    if (players.length >= 5) {
      players[idx++].role = 'DOCTOR';
    }
    while (idx < players.length) {
      players[idx++].role = 'CITIZEN';
    }

    match.gameData.phase = 'NIGHT';
    match.gameData.nightActions = {
      killTarget: null,
      savedTarget: null,
      investigatedTarget: null
    };

    const numberedList = players.map((p, i) => `${i + 1}. *${p.name}*`).join('\n');

    // Notificar os jogadores no privado com seus papéis e lista numerada
    for (const player of players) {
      const roleCfg = MAFIA_CONFIG.roles[player.role];
      let actionHint = '';
      if (player.role === 'MAFIA') actionHint = `\n\n🎯 Ação noturna no PV: *${this.prefix}matar <número>*\n${numberedList}`;
      else if (player.role === 'DOCTOR') actionHint = `\n\n💉 Ação noturna no PV: *${this.prefix}curar <número>*\n${numberedList}`;
      else if (player.role === 'DETECTIVE') actionHint = `\n\n🔍 Ação noturna no PV: *${this.prefix}investigar <número>*\n${numberedList}`;

      const dm = `🎭 *A TUA IDENTIDADE SECRETA NA MÁFIA:*\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `Papel: *${roleCfg.icon} ${roleCfg.name}*\n` +
        `Equipa: *${roleCfg.team === 'mafia' ? 'MÁFIA' : 'CIDADE'}*\n` +
        `Missão: ${roleCfg.desc}\n` +
        `Mantém sigilo absoluto!${actionHint}`;

      try {
        const targetJid = player.rawId || `${player.id}@c.us`;
        await this.client.sendMessage(targetJid, dm);
      } catch (err) {
        console.warn(`[MAFIA] Não foi possível enviar PV para ${player.id}:`, err.message);
      }
    }

    await replyFn(
      `🌙 *A NOITE CAIU SOBRE A CIDADE!* 🌙\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `Todos os cidadãos fecham os olhos e vão dormir.\n` +
      `Os papéis especiais receberam instruções no privado do bot.\n` +
      `⏱️ A noite dura *35 segundos*!`
    );

    match.timers.nightTimer = setTimeout(() => {
      this.resolveMafiaNight(groupId, replyFn);
    }, 35000);
  }

  handleMafiaPrivateAction(senderId, action, targetId, replyFn) {
    // Procura em que grupo o jogador tem partida de Máfia ativa
    let targetMatch = null;
    let targetGroupId = null;

    const sId = cleanId(senderId);
    for (const [gId, match] of this.matches.entries()) {
      if (match.gameType === 'mafia' && match.state === 'PLAYING' && match.participants.has(sId)) {
        targetMatch = match;
        targetGroupId = gId;
        break;
      }
    }

    if (!targetMatch || targetMatch.gameData.phase !== 'NIGHT') {
      return { success: false, reason: 'not_night_phase' };
    }

    const actor = targetMatch.participants.get(sId);
    if (!actor.isAlive) return { success: false, reason: 'you_are_dead' };

    const alive = [...targetMatch.participants.values()].filter(p => p.isAlive);
    let targetPlayer = null;
    const num = parseInt(targetId, 10);
    if (!isNaN(num) && num >= 1 && num <= alive.length) {
      targetPlayer = alive[num - 1];
    } else {
      targetPlayer = targetMatch.participants.get(cleanId(targetId));
    }
    if (!targetPlayer || !targetPlayer.isAlive) return { success: false, reason: 'invalid_target' };
    const tId = targetPlayer.id;

    if (actor.role === 'MAFIA' && action === 'matar') {
      targetMatch.gameData.nightActions.killTarget = tId;
      return { success: true, message: `🎯 Alvo marcado para execução: *${targetPlayer.name}*!` };
    }

    if (actor.role === 'DOCTOR' && action === 'curar') {
      targetMatch.gameData.nightActions.savedTarget = tId;
      return { success: true, message: `💉 *${targetPlayer.name}* será protegido de atentados esta noite!` };
    }

    if (actor.role === 'DETECTIVE' && action === 'investigar') {
      if (targetMatch.gameData.nightActions.investigatedTarget) {
        return { success: true, message: '⚠️ Já realizaste a tua investigação nesta noite! Aguarda o amanhecer.' };
      }
      targetMatch.gameData.nightActions.investigatedTarget = tId;
      const isMafia = targetPlayer.role === 'MAFIA';
      return {
        success: true,
        message: `🔍 Relatório da Investigação: *${targetPlayer.name}* é ${isMafia ? '🚨 *MAFIOSO!*' : '🟢 *Inocente / Cidadão!*'}`
      };
    }

    return { success: false, reason: 'invalid_action' };
  }

  async resolveMafiaNight(groupId, replyFn) {
    const match = this.matches.get(groupId);
    if (!match || match.gameType !== 'mafia') return;

    match.gameData.phase = 'DAY';
    const { killTarget, savedTarget } = match.gameData.nightActions;

    let dayNews = '';
    if (killTarget && killTarget !== savedTarget) {
      const victim = match.participants.get(killTarget);
      if (victim) {
        victim.isAlive = false;
        dayNews = MAFIA_CONFIG.narratives.dayStartKill(victim.name);
      }
    } else {
      dayNews = MAFIA_CONFIG.narratives.dayStartPeaceful;
    }

    // Verifica se o jogo acabou
    if (this.checkMafiaEndCondition(groupId, replyFn)) return;

    const aliveList = [...match.participants.values()]
      .filter(p => p.isAlive)
      .map((p, i) => `${i + 1}. *${p.name}* (\`@${p.id}\`)`)
      .join('\n');

    await replyFn(
      `${dayNews}\n\n` +
      `👥 *CIDADÃOS VIVOS:*\n${aliveList}\n\n` +
      `🗣️ Discussão aberta no grupo! Têm *40 segundos* para debater antes do tribunal!`
    );

    match.timers.dayTimer = setTimeout(() => {
      this.launchMafiaVoting(groupId, replyFn);
    }, 40000);
  }

  async launchMafiaVoting(groupId, replyFn) {
    const match = this.matches.get(groupId);
    if (!match || match.gameType !== 'mafia') return;

    match.gameData.phase = 'VOTING';
    match.gameData.votes = new Map();

    for (const p of match.participants.values()) {
      p.hasVoted = false;
    }

    await replyFn(
      `${MAFIA_CONFIG.narratives.votingTime}\n` +
      `Votem com: *${this.prefix}votar @suspeito* ou *${this.prefix}votar <número>*\n` +
      `⏱️ O tribunal fecha em *35 segundos*!`
    );

    match.timers.voteTimer = setTimeout(() => {
      this.resolveMafiaVotes(groupId, replyFn);
    }, 35000);
  }

  handleMafiaVote(groupId, voterId, targetIdentifier, replyFn) {
    const match = this.matches.get(groupId);
    if (!match || match.gameType !== 'mafia' || match.gameData.phase !== 'VOTING') {
      return { success: false, reason: 'not_voting_phase' };
    }

    const vId = cleanId(voterId);
    const voter = match.participants.get(vId);
    if (!voter || !voter.isAlive) return { success: false, reason: 'dead_cannot_vote' };
    if (voter.hasVoted) return { success: false, reason: 'already_voted' };

    const alive = [...match.participants.values()].filter(p => p.isAlive);
    let target = null;
    const num = parseInt(targetIdentifier, 10);
    if (!isNaN(num) && num >= 1 && num <= alive.length) {
      target = alive[num - 1];
    } else {
      target = match.participants.get(cleanId(targetIdentifier));
    }

    if (!target || !target.isAlive) return { success: false, reason: 'invalid_target' };

    match.gameData.votes.set(vId, target.id);
    voter.hasVoted = true;

    if (match.gameData.votes.size >= alive.length) {
      if (match.timers.voteTimer) clearTimeout(match.timers.voteTimer);
      this.resolveMafiaVotes(groupId, replyFn);
    }

    return { success: true, targetName: target.name };
  }

  async resolveMafiaVotes(groupId, replyFn) {
    const match = this.matches.get(groupId);
    if (!match || match.gameType !== 'mafia') return;

    const votesCount = new Map();
    for (const tId of match.gameData.votes.values()) {
      votesCount.set(tId, (votesCount.get(tId) || 0) + 1);
    }

    let topVotes = 0;
    let lynchedId = null;
    for (const [tId, count] of votesCount.entries()) {
      if (count > topVotes) {
        topVotes = count;
        lynchedId = tId;
      }
    }

    if (lynchedId && topVotes > 0) {
      const lynched = match.participants.get(lynchedId);
      lynched.isAlive = false;
      const roleCfg = MAFIA_CONFIG.roles[lynched.role];
      await replyFn(MAFIA_CONFIG.narratives.eliminationVote(lynched.name, roleCfg));
    } else {
      await replyFn('⚖️ O tribunal terminou em empate! Nenhum suspeito foi executado hoje.');
    }

    if (this.checkMafiaEndCondition(groupId, replyFn)) return;

    // Próxima noite
    match.gameData.phase = 'NIGHT';
    match.gameData.nightActions = { killTarget: null, savedTarget: null, investigatedTarget: null };

    const aliveForNight = [...match.participants.values()].filter(p => p.isAlive).map((p, i) => `${i + 1}. *${p.name}*`).join('\n');
    await replyFn(`🌙 A noite cai novamente sobre a cidade... fechem os olhos! (30s)\n\n👥 *Sobreviventes para ações no PV:*\n${aliveForNight}`);
    match.timers.nightTimer = setTimeout(() => {
      this.resolveMafiaNight(groupId, replyFn);
    }, 30000);
  }

  checkMafiaEndCondition(groupId, replyFn) {
    const match = this.matches.get(groupId);
    if (!match || match.gameType !== 'mafia') return false;

    const alive = [...match.participants.values()].filter(p => p.isAlive);
    const aliveMafia = alive.filter(p => p.role === 'MAFIA');
    const aliveTown = alive.filter(p => p.role !== 'MAFIA');

    if (aliveMafia.length === 0) {
      match.state = 'FINISHED';
      const townIds = [...match.participants.values()].filter(p => p.role !== 'MAFIA').map(p => p.id);
      this.distributeRewards(match, townIds, 800, 150, 70);
      replyFn(
        `🎉 *VITÓRIA DOS CIDADÃOS!* 🎉\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `Todos os mafiosos foram eliminados! A paz regressou à cidade do EXIT 8!\n` +
        `💰 Recompensas atribuídas aos cidadãos sobreviventes!`
      );
      this.clearMatchTimers(match);
      this.matches.delete(groupId);
      return true;
    }

    if (aliveMafia.length >= aliveTown.length) {
      match.state = 'FINISHED';
      const mafiaIds = [...match.participants.values()].filter(p => p.role === 'MAFIA').map(p => p.id);
      this.distributeRewards(match, mafiaIds, 900, 150, 80);
      replyFn(
        `☠️ *VITÓRIA DA MÁFIA!* 🔫\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `A Máfia dominou a cidade e eliminou a resistência dos cidadãos!\n` +
        `Os mafiosos eram: *${mafiaIds.map(id => match.participants.get(id)?.name).join(', ')}*!\n` +
        `💰 Recompensas atribuídas à família mafiosa!`
      );
      this.clearMatchTimers(match);
      this.matches.delete(groupId);
      return true;
    }

    return false;
  }
}

module.exports = { PartyGameManager };
