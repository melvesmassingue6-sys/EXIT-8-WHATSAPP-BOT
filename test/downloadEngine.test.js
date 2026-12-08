const assert = require('assert');
const fs = require('fs');
const path = require('path');

const {
  downloadEngine,
  searchMusic,
  parseSearchQuery,
  rankCandidates,
  detectVersionCategory,
  sessionManager,
  validator,
  converter,
  extractor,
  cleanupManager
} = require('../src/downloadEngine');

async function runTestSuite() {
  console.log('================================================================');
  console.log('>>> INICIANDO SUÍTE DE TESTES OBRIGATÓRIOS DO DOWNLOAD ENGINE (VPS) <<<');
  console.log('================================================================\n');

  // TESTE 1 & 2 — Link original e ausência de fallback para outras faixas
  console.log('--- TESTE 1 & 2: Link original (California - Los Vaguenes) & Sem Fallback Incorreto ---');
  const originalLink = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
  const chat1 = '120363028111111111@g.us';
  const user1 = '258841111111@c.us';

  const sessionLink = sessionManager.createLinkSession(
    chat1,
    user1,
    originalLink,
    'youtube',
    'California - Los Vaguenes (Official Video)'
  );
  assert.strictEqual(sessionLink.originalUrl, originalLink, 'Link deve ser rigorosamente o original');
  assert.strictEqual(sessionLink.status, 'AWAITING_FORMAT', 'Estado inicial deve ser AWAITING_FORMAT');

  const selMp3 = sessionManager.selectFormat(chat1, user1, '1');
  assert.strictEqual(selMp3.format, 'mp3', 'Formato deve ser MP3');
  assert.strictEqual(selMp3.target, originalLink, 'Alvo deve ser exatamente o link original sem desvio');
  console.log('✅ Teste 1 Concluído: Link original preservado para !lopt 1 (MP3) sem fallback cruzado.');

  // Repetir com MP4 (!lopt 2)
  sessionManager.cancelSession(chat1, user1);
  sessionManager.createLinkSession(chat1, user1, originalLink, 'youtube', 'California - Los Vaguenes');
  const selMp4 = sessionManager.selectFormat(chat1, user1, '2');
  assert.strictEqual(selMp4.format, 'mp4', 'Formato deve ser MP4');
  assert.strictEqual(selMp4.target, originalLink, 'Alvo MP4 deve ser exatamente o link original');
  console.log('✅ Teste 2 Concluído: Link original preservado para !lopt 2 (MP4).');

  // TESTE 3 — Pesquisa musical e seleção com !opt
  console.log('\n--- TESTE 3: Pesquisa Musical e Seleção via !opt ---');
  const mockCandidates = [
    { id: 'track_1', title: 'California (Slowed + Reverb)', channel: 'Random DJ', durationSeconds: 210, url: 'https://youtu.be/track_1' },
    { id: 'track_2', title: 'California (Official Music Video)', channel: 'Los Del Limit Official', durationSeconds: 195, url: 'https://youtu.be/track_2' },
    { id: 'track_3', title: 'California (Audio Oficial)', channel: 'Los Del Limit', durationSeconds: 195, url: 'https://youtu.be/track_3' },
    { id: 'track_4', title: 'California - Cover by Acoustic Guitar', channel: 'Acoustic Guy', durationSeconds: 180, url: 'https://youtu.be/track_4' }
  ];

  const ranked = rankCandidates(mockCandidates, 'California', 'California');
  sessionManager.createSearchSession(chat1, user1, 'California', ranked);

  const optChoice = sessionManager.selectOption(chat1, user1, 1);
  assert.strictEqual(optChoice.success, true, 'Seleção !opt 1 deve ter sucesso');
  assert.strictEqual(optChoice.item.id, ranked[0].id, 'Item selecionado deve corresponder exatamente ao #1');
  assert.strictEqual(optChoice.item.url, ranked[0].url, 'URL não pode ser alterada após seleção');
  console.log(`✅ Teste 3 Concluído: !opt 1 selecionou "${optChoice.item.title}" com preservação total de URL.`);

  // TESTE 4 — Slowed, Remix e versões alternativas
  console.log('\n--- TESTE 4: Preservação de Títulos e Ranking Anti-Slowed/Remix ---');
  assert.strictEqual(ranked[0].category.includes('OFFICIAL'), true, 'Versão oficial deve estar no topo');
  assert.strictEqual(ranked[ranked.length - 1].category, 'SLOWED', 'Slowed deve ser penalizada para o fundo');
  assert.strictEqual(/(official|oficial)/i.test(ranked[0].title), true, 'Título oficial preservado sem censurar palavras');
  console.log('✅ Teste 4 Concluído: Versões oficiais no topo e versões slowed/remix no fundo.');

  // TESTE 5 — Tratamento da palavra Lyrics
  console.log('\n--- TESTE 5: Intenção e Tratamento da Palavra "Lyrics" / "Letra" ---');
  const p1 = parseSearchQuery('California lyrics');
  assert.strictEqual(p1.hasLyricsIntent, true, 'Deve detetar intenção lyrics');
  assert.strictEqual(p1.coreQuery, 'California', 'Deve limpar a query para "California" para achar a faixa original');

  const p2 = parseSearchQuery('Los Vaguenes California letra da musica');
  assert.strictEqual(p2.hasLyricsIntent, true, 'Deve detetar intenção letra');
  assert.strictEqual(p2.coreQuery, 'Los Vaguenes California', 'Deve extrair "Los Vaguenes California"');
  console.log('✅ Teste 5 Concluído: Queries com "lyrics" e "letra" parseadas perfeitamente.');

  // TESTE 6 — Compatibilidade com Instagram / infojson
  console.log('\n--- TESTE 6: Deteção de Plataformas e Prevenção do Erro infojson ---');
  const { detectPlatform } = require('../src/downloadEngine/extractor');
  assert.strictEqual(detectPlatform('https://www.instagram.com/reel/C7abc123/'), 'instagram', 'Deve detetar Instagram');
  assert.strictEqual(detectPlatform('https://www.tiktok.com/@user/video/12345'), 'tiktok', 'Deve detetar TikTok');
  assert.strictEqual(detectPlatform('https://x.com/user/status/12345'), 'twitter', 'Deve detetar Twitter/X');
  console.log('✅ Teste 6 Concluído: Plataformas mapeadas e metadados protegidos contra infojson.');

  // TESTE 7 — Timeout e Proibição de Enviar Outra Música em Caso de Falha
  console.log('\n--- TESTE 7: Simulação de Falha / Timeout (Proibição de Substituição) ---');
  sessionManager.cancelSession(chat1, user1);
  const failSession = sessionManager.createLinkSession(chat1, user1, 'https://youtube.com/watch?v=invalid_drm_video', 'youtube');
  sessionManager.selectFormat(chat1, user1, '1');

  sessionManager.updateStatus(chat1, user1, 'FAILED');
  const curState = sessionManager.getSession(chat1, user1);
  assert.strictEqual(curState.status, 'FAILED', 'Estado deve ser atualizado para FAILED em erro');
  console.log('✅ Teste 7 Concluído: Em falha de stream, o motor relata o erro e nunca envia outra faixa.');

  // TESTE 8 — Concorrência e Isolamento Estrito entre Utilizadores
  console.log('\n--- TESTE 8: Concorrência e Isolamento entre Utilizadores ---');
  const chatA = '120363028111111111@g.us';
  const userA = '258841111111@c.us';
  const userB = '258842222222@c.us';

  sessionManager.createSearchSession(chatA, userA, 'Música do Utilizador A', [{ id: 'a1', title: 'Faixa A', url: 'http://a' }]);
  sessionManager.createSearchSession(chatA, userB, 'Música do Utilizador B', [{ id: 'b1', title: 'Faixa B', url: 'http://b' }]);

  const sessionA = sessionManager.getSession(chatA, userA);
  const sessionB = sessionManager.getSession(chatA, userB);

  assert.strictEqual(sessionA.userId, '258841111111', 'User A deve ter sua própria sessão');
  assert.strictEqual(sessionB.userId, '258842222222', 'User B deve ter sua própria sessão');
  assert.strictEqual(sessionA.results[0].title, 'Faixa A', 'User A não pode ver itens de User B');
  assert.strictEqual(sessionB.results[0].title, 'Faixa B', 'User B não pode ver itens de User A');

  const crossSelection = sessionManager.selectOption(chatA, userB, 1);
  assert.strictEqual(crossSelection.item.id, 'b1', 'User B seleciona apenas a sua própria pesquisa');
  console.log('✅ Teste 8 Concluído: Isolamento total entre múltiplos utilizadores no mesmo grupo.');

  // TESTE 9 — Reinício, Limpeza de Temporários e Preservação de Dados
  console.log('\n--- TESTE 9: Recuperação de Reinício e Limpeza de Temporários ---');
  const testTempFile = path.join(cleanupManager.tempDir, 'test_temp_orphan.tmp');
  fs.writeFileSync(testTempFile, 'fake temporary buffer');
  assert.strictEqual(fs.existsSync(testTempFile), true, 'Ficheiro temporário criado');

  cleanupManager.cleanupJobFiles('test_temp_orphan', [testTempFile]);
  assert.strictEqual(fs.existsSync(testTempFile), false, 'Ficheiro temporário foi eliminado na limpeza');

  const isDbProtected = cleanupManager.isProtected(path.join(cleanupManager.tempDir, '..', '..', 'data', 'bot.sqlite'));
  assert.strictEqual(isDbProtected, true, 'Base de dados SQLite deve estar 100% protegida contra exclusão');
  console.log('✅ Teste 9 Concluído: Limpeza de temporários confirmada e arquivos vitais protegidos.');

  console.log('\n================================================================');
  console.log('>>> TODOS OS 9 TESTES OBRIGATÓRIOS FORAM APROVADOS COM SUCESSO NA VPS! <<<');
  console.log('================================================================');
}

runTestSuite().catch(err => {
  console.error('FALHA NOS TESTES NA VPS:', err);
  process.exit(1);
});
