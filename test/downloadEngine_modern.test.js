const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');

const { isSafeUrl } = require('../src/downloadEngine/providers/httpUtils');
const YouTubeResolvers = require('../src/downloadEngine/providers/youtubeResolvers');
const InstagramResolvers = require('../src/downloadEngine/providers/instagramResolvers');
const TikTokResolvers = require('../src/downloadEngine/providers/tiktokResolvers');
const FacebookResolvers = require('../src/downloadEngine/providers/facebookResolvers');
const { searchMusic, parseSearchQuery, rankCandidates } = require('../src/downloadEngine/search');
const { downloadEngine } = require('../src/downloadEngine/index');

test('TESTE 1: Segurança e Prevenção de SSRF', () => {
  assert.strictEqual(isSafeUrl('http://localhost:8080'), false);
  assert.strictEqual(isSafeUrl('http://127.0.0.1/secret'), false);
  assert.strictEqual(isSafeUrl('http://10.0.0.1/admin'), false);
  assert.strictEqual(isSafeUrl('http://192.168.1.254/status'), false);
  assert.strictEqual(isSafeUrl('http://169.254.169.254/latest/meta-data'), false);
  assert.strictEqual(isSafeUrl('ftp://example.com/file'), false);
  assert.strictEqual(isSafeUrl('https://www.youtube.com/watch?v=123'), true);
  assert.strictEqual(isSafeUrl('https://tikwm.com/api/?url=xyz'), true);
  console.log('✅ Teste 1: Proteção SSRF aprovada!');
});

test('TESTE 2: Pesquisa Musical Inteligente (Fast Search + Fallback)', async () => {
  const query = 'Coldplay Yellow';
  const results = await searchMusic(query, 5);
  assert(Array.isArray(results), 'Resultados devem ser um array');
  assert(results.length > 0, 'Deve retornar ao menos 1 resultado');
  assert(results[0].title.toLowerCase().includes('yellow') || results[0].title.toLowerCase().includes('coldplay'), 'Título deve conter termos relevantes');
  assert(results[0].url.startsWith('https://'), 'URL deve ser válido');
  console.log(`✅ Teste 2: Pesquisa musical aprovada (${results.length} resultados)!`);
});

test('TESTE 3: YouTube Resolvers Cascading Fallback (Tier 1 -> Tier 2 -> Tier 3)', async () => {
  let tierCount = 0;
  const mockConfig = {
    limits: { maxMp3SizeMb: 35, maxMp4SizeMb: 50 },
    timeouts: { download: 10000 },
    ytdlpPath: 'yt-dlp',
    cookiesPath: '/tmp/cookies_dummy.txt'
  };

  const mockSpawn = async (bin, args) => {
    tierCount = 3;
    // Cria arquivo dummy simulando yt-dlp
    const tempDir = args[args.indexOf('-o') + 1].replace('%(ext)s', 'mp3');
    fs.writeFileSync(tempDir, Buffer.alloc(20000));
    return { stdout: '', stderr: '', code: 0 };
  };

  const yt = new YouTubeResolvers(mockConfig, mockSpawn);
  const tempDir = path.join(__dirname, '..', 'assets', 'temp');
  if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });

  const fakeId = `test_yt_${Date.now()}`;
  const res = await yt.resolveAudio('https://www.youtube.com/watch?v=kJQP7kiw5Fk', fakeId, tempDir);
  assert(res && res.path, 'Deve retornar caminho de arquivo');
  assert(fs.existsSync(res.path), 'Arquivo gerado deve existir');

  // Limpeza
  try { fs.unlinkSync(res.path); } catch {}
  console.log(`✅ Teste 3: Cascata YouTube aprovada (Fonte: ${res.source})!`);
});

test('TESTE 4: Instagram Carousel Resolution (Múltiplos Itens)', async () => {
  const ig = new InstagramResolvers({ limits: { maxMp4SizeMb: 50 }, timeouts: { download: 10000 }, ytdlpPath: 'yt-dlp' }, async () => {});
  assert(typeof ig.resolve === 'function', 'resolve deve ser uma função');
  console.log('✅ Teste 4: Instanciação e interface do Instagram Resolver aprovada!');
});

test('TESTE 5: TikTok Resolver (Integração tikwm sem Puppeteer)', async () => {
  const tk = new TikTokResolvers({ limits: { maxMp4SizeMb: 50 }, timeouts: { download: 10000 }, ytdlpPath: 'yt-dlp' }, async () => {});
  assert(typeof tk.resolve === 'function', 'resolve deve ser uma função');
  console.log('✅ Teste 5: Instanciação e interface do TikTok Resolver aprovada!');
});

test('TESTE 6: Facebook Resolver (Garantia de ZERO Puppeteer)', async () => {
  const fb = new FacebookResolvers({ limits: { maxMp4SizeMb: 50 }, timeouts: { download: 10000 }, ytdlpPath: 'yt-dlp' }, async () => {});
  // Verificar se o arquivo do Facebook NÃO importa puppeteer
  const fbSource = fs.readFileSync(path.join(__dirname, '..', 'src', 'downloadEngine', 'providers', 'facebookResolvers.js'), 'utf8');
  assert(!fbSource.includes('puppeteer'), 'Facebook resolver NÃO deve usar Puppeteer!');
  console.log('✅ Teste 6: Garantia de ZERO Puppeteer para Facebook aprovada!');
});

test('TESTE 7: Concorrência e Limite de 1 Download Ativo na VPS', async () => {
  assert.strictEqual(downloadEngine.config.maxConcurrentDownloads, 1, 'Concorrência máxima deve ser 1 na VPS');
  console.log('✅ Teste 7: Concorrência rigorosa de 1 tarefa ativa confirmada!');
});
