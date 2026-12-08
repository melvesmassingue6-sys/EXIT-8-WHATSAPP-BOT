/**
 * EXIT 8 — Download Engine Search
 * Motor de pesquisa musical e ordenação de versões inspirado no VidMate
 * Primário: Busca HTTP ultra-rápida via YouTube HTML/JSON (~200ms, 0 RAM extra)
 * Fallback: yt-dlp flat-playlist com ranking de relevância
 */

const { spawn } = require('child_process');
const https = require('https');
const config = require('./config');

/**
 * Remove palavras de intenção de busca para encontrar a obra original
 */
function parseSearchQuery(rawQuery) {
  const cleanRaw = String(rawQuery || '').trim();
  const lyricsPattern = /\b(letra\s*da\s*m[uú]sica|video\s*com\s*letra|lyric\s*video|com\s*letra|lyrics?|letras?)\b/gi;
  const hasLyricsIntent = lyricsPattern.test(cleanRaw);

  let coreQuery = cleanRaw.replace(lyricsPattern, ' ').replace(/\s+/g, ' ').trim();

  // Limpeza de outros sufixos de busca comuns
  const noisePattern = /\b(official\s*(music\s*)?video|official\s*audio|clipe\s*oficial|[aá]udio\s*oficial|hd|4k|hq)\b/gi;
  const stripped = coreQuery.replace(noisePattern, ' ').replace(/\s+/g, ' ').trim();
  if (stripped.length >= 2) {
    coreQuery = stripped;
  }

  return {
    originalQuery: cleanRaw,
    coreQuery,
    hasLyricsIntent
  };
}

/**
 * Detecta a categoria de versão de uma faixa a partir dos metadados e título
 */
function detectVersionCategory(item) {
  const title = String(item.title || '').toLowerCase();
  const desc = String(item.description || '').toLowerCase();
  const channel = String(item.channel || item.uploader || '').toLowerCase();

  if (/\b(slowed(\s*\+?\s*reverb)?|slow\s*reverb|chopped)\b/i.test(title)) {
    return 'SLOWED';
  }
  if (/\b(sped\s*up|speed\s*up|fast\s*version)\b/i.test(title)) {
    return 'SPED_UP';
  }
  if (/\b(nightcore|daycore)\b/i.test(title)) {
    return 'NIGHTCORE';
  }
  if (/\b(remix|edit|club\s*mix|extended\s*mix|bootleg|flip)\b/i.test(title)) {
    return 'REMIX';
  }
  if (/\b(cover|ac[oó]ustico\s*cover|tributo|karaoke|instrumental|playback)\b/i.test(title)) {
    return 'COVER';
  }
  if (/\b(live|ao\s*vivo|en\s*vivo|in\s*concert|festival|tour)\b/i.test(title)) {
    return 'LIVE';
  }
  if (/\b(lyrics?|letras?|lyric\s*video)\b/i.test(title)) {
    return 'LYRICS_VIDEO';
  }
  if (/\b(official\s*audio|[aá]udio\s*oficial)\b/i.test(title)) {
    return 'OFFICIAL_AUDIO';
  }
  if (/\b(official\s*(music\s*)?video|clipe\s*oficial|v[ií]deo\s*oficial)\b/i.test(title)) {
    return 'OFFICIAL_VIDEO';
  }
  if (channel.includes('vevo') || channel.includes('topic') || channel.includes('official') || channel.includes('records')) {
    return 'OFFICIAL_RELEASE';
  }

  return 'ORIGINAL';
}

/**
 * Motor de pontuação e classificação de versões
 */
function rankCandidates(candidates, originalQuery, coreQuery) {
  const lowerOrig = (originalQuery || '').toLowerCase();
  const lowerCore = (coreQuery || originalQuery || '').toLowerCase();

  const userWantsSlowed = /\b(slowed|reverb)\b/i.test(lowerOrig);
  const userWantsSpedUp = /\b(sped\s*up|speed\s*up)\b/i.test(lowerOrig);
  const userWantsNightcore = /\bnightcore\b/i.test(lowerOrig);
  const userWantsRemix = /\bremix\b/i.test(lowerOrig);
  const userWantsCover = /\bcover\b/i.test(lowerOrig);
  const userWantsLive = /\b(live|ao\s*vivo)\b/i.test(lowerOrig);
  const userWantsInstrumental = /\b(instrumental|karaoke)\b/i.test(lowerOrig);
  const userWantsLyrics = /\b(lyrics?|letra)\b/i.test(lowerOrig);

  return candidates.map(item => {
    let score = 1000;
    const category = detectVersionCategory(item);
    item.category = category;

    const title = String(item.title || '').toLowerCase();
    const channel = String(item.channel || '').toLowerCase();

    // 1. Relevância léxica: termos centrais no título e canal
    const coreWords = lowerCore.split(/\s+/).filter(w => w.length > 2);
    let matchedWords = 0;
    for (const word of coreWords) {
      if (title.includes(word)) matchedWords++;
      if (channel.includes(word)) matchedWords += 0.5;
    }
    score += matchedWords * 100;

    // 2. Bonificações oficiais
    if (category === 'OFFICIAL_AUDIO') score += 350;
    if (category === 'OFFICIAL_VIDEO') score += 300;
    if (category === 'OFFICIAL_RELEASE') score += 250;
    if (channel.includes('vevo') || channel.includes('- topic')) score += 200;

    // 3. Tratamento de Lyrics
    if (category === 'LYRICS_VIDEO') {
      if (userWantsLyrics) {
        score += 250;
      } else {
        score -= 50;
      }
    }

    // 4. Penalizações severas para versões alternativas quando NÃO solicitadas
    if (category === 'SLOWED' && !userWantsSlowed) score -= 900;
    if (category === 'SPED_UP' && !userWantsSpedUp) score -= 900;
    if (category === 'NIGHTCORE' && !userWantsNightcore) score -= 950;
    if (category === 'REMIX' && !userWantsRemix) score -= 700;
    if (category === 'COVER' && !userWantsCover) score -= 600;
    if (category === 'LIVE' && !userWantsLive) score -= 350;
    if (category === 'INSTRUMENTAL' && !userWantsInstrumental) score -= 500;

    // Se o usuário explicitamente pediu a versão, bonifica
    if (userWantsSlowed && category === 'SLOWED') score += 800;
    if (userWantsSpedUp && category === 'SPED_UP') score += 800;
    if (userWantsNightcore && category === 'NIGHTCORE') score += 800;
    if (userWantsRemix && category === 'REMIX') score += 800;
    if (userWantsCover && category === 'COVER') score += 800;
    if (userWantsLive && category === 'LIVE') score += 800;

    // Penalizar faixas excessivamente longas (podcasts, compilações de 1 hora)
    if (item.durationSeconds && item.durationSeconds > config.limits.maxDurationSeconds) {
      score -= 800;
    }

    item._score = score;
    return item;
  }).sort((a, b) => b._score - a._score);
}

function parseDurationSeconds(durStr) {
  if (!durStr || typeof durStr !== 'string') return 0;
  const parts = durStr.split(':').map(Number);
  if (parts.some(isNaN)) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

function formatDuration(sec) {
  if (!sec || isNaN(sec) || sec <= 0) return 'N/A';
  const total = Math.floor(Number(sec));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}


async function searchYouTubeInnertube(query, limit = 8) {
  try {
    const axios = require('axios');
    const res = await axios.post('https://www.youtube.com/youtubei/v1/search', {
      context: {
        client: {
          clientName: 'WEB',
          clientVersion: '2.20240401.00.00',
          hl: 'pt',
          gl: 'BR'
        }
      },
      query: String(query || '').trim()
    }, {
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36'
      },
      timeout: 7000
    });

    const sections = res.data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
    const results = [];
    const seen = new Set();
    for (const sec of sections) {
      const items = sec.itemSectionRenderer?.contents || [];
      for (const item of items) {
        const vr = item.videoRenderer;
        if (vr && vr.videoId && !seen.has(vr.videoId)) {
          const title = vr.title?.runs?.map(r => r.text).join('') || vr.title?.simpleText;
          if (!title) continue;
          seen.add(vr.videoId);
          const durStr = vr.lengthText?.simpleText || 'N/A';
          results.push({
            id: vr.videoId,
            url: `https://www.youtube.com/watch?v=${vr.videoId}`,
            title,
            channel: vr.ownerText?.runs?.[0]?.text || 'Oficial',
            duration: durStr,
            durationSeconds: parseDurationSeconds(durStr),
            views: vr.viewCountText?.simpleText || 'N/A',
            platform: 'youtube',
            thumbnail: `https://i.ytimg.com/vi/${vr.videoId}/hqdefault.jpg`
          });
          if (results.length >= limit) break;
        }
      }
      if (results.length >= limit) break;
    }
    return results;
  } catch {
    return [];
  }
}

/**
 * Busca HTTP primária ultra-leve no YouTube (zero subprocessos)
 */
async function searchYouTubeHttp(query, limit = 8) {
  return new Promise((resolve) => {
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
    const req = https.get(url, {
      timeout: 5000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept-Language': 'pt-PT,pt;q=0.9,en-US;q=0.8,en;q=0.7'
      }
    }, res => {
      let html = '';
      res.on('data', chunk => { html += chunk; });
      res.on('end', () => {
        try {
          const match = html.match(/var ytInitialData = ({.*?});<\/script>/s) || html.match(/ytInitialData = ({.*?});/s);
          if (match) {
            const data = JSON.parse(match[1]);
            const sections = data.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
            const results = [];
            const seen = new Set();
            for (const sec of sections) {
              const contents = sec.itemSectionRenderer?.contents || [];
              for (const item of contents) {
                const vr = item.videoRenderer;
                if (vr && vr.videoId && !seen.has(vr.videoId)) {
                  const titleText = vr.title?.runs?.map(r => r.text).join('') || vr.title?.simpleText;
                  if (!titleText) continue;
                  seen.add(vr.videoId);
                  const durStr = vr.lengthText?.simpleText || 'N/A';
                  const durSec = parseDurationSeconds(durStr);
                  results.push({
                    id: vr.videoId,
                    url: `https://www.youtube.com/watch?v=${vr.videoId}`,
                    title: titleText,
                    channel: vr.ownerText?.runs?.[0]?.text || 'Oficial',
                    duration: durStr,
                    durationSeconds: durSec,
                    views: vr.viewCountText?.simpleText || 'N/A',
                    platform: 'youtube',
                    thumbnail: `https://i.ytimg.com/vi/${vr.videoId}/hqdefault.jpg`
                  });
                  if (results.length >= limit) break;
                }
              }
              if (results.length >= limit) break;
            }
            if (results.length > 0) {
              return resolve(results);
            }
          }
        } catch {}
        resolve([]);
      });
    });

    req.on('timeout', () => { req.destroy(); resolve([]); });
    req.on('error', () => resolve([]));
  });
}

/**
 * Busca fallback no YouTube via yt-dlp
 */
async function searchYouTubeYtdlp(searchQuery, poolSize) {
  const args = [
    '--no-playlist',
    '--flat-playlist',
    '--no-warnings',
    '--geo-bypass',
    '--force-ipv4',
    '--no-check-certificates',
    '--socket-timeout', '10',
    '--dump-single-json'
  ];

  const fs = require('fs');
  if (fs.existsSync(config.cookiesPath)) {
    args.push('--cookies', config.cookiesPath);
  }

  args.push(`ytsearch${poolSize}:${searchQuery}`);

  return new Promise((resolve) => {
    let stdoutData = '';
    const child = spawn(config.ytdlpPath, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    });

    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch {}
      resolve([]);
    }, config.timeouts.search);

    child.stdout.on('data', chunk => { stdoutData += chunk.toString(); });
    child.on('error', () => { clearTimeout(timer); resolve([]); });
    child.on('close', () => {
      clearTimeout(timer);
      if (!stdoutData.trim()) return resolve([]);
      try {
        const rawJson = JSON.parse(stdoutData.trim());
        let entries = [];
        if (rawJson && Array.isArray(rawJson.entries)) {
          entries = rawJson.entries.filter(Boolean);
        } else if (rawJson && rawJson.id) {
          entries = [rawJson];
        }

        const candidates = [];
        const seenIds = new Set();

        for (const entry of entries) {
          if (!entry || !entry.id) continue;
          if (seenIds.has(entry.id)) continue;
          seenIds.add(entry.id);

          const durSec = Number(entry.duration) || 0;
          let url = entry.webpage_url;
          if (!url || !/^https?:\/\//i.test(url)) {
            url = `https://www.youtube.com/watch?v=${entry.id}`;
          }

          candidates.push({
            id: entry.id,
            title: String(entry.title || '').trim(),
            channel: String(entry.uploader || entry.channel || 'Oficial').trim(),
            duration: formatDuration(durSec),
            durationSeconds: durSec,
            views: entry.view_count ? Number(entry.view_count).toLocaleString('pt-PT') : 'N/A',
            url,
            platform: 'youtube',
            thumbnail: entry.thumbnail || (Array.isArray(entry.thumbnails) && entry.thumbnails.length > 0 ? entry.thumbnails[entry.thumbnails.length - 1].url : null)
          });
        }
        resolve(candidates);
      } catch {
        resolve([]);
      }
    });
  });
}

/**
 * Executa busca inteligente no YouTube (HTTP primário -> yt-dlp fallback)
 */
async function searchMusic(rawQuery, maxResults = config.limits.maxSearchResults) {
  const parsed = parseSearchQuery(rawQuery);
  const searchQuery = parsed.coreQuery || rawQuery;
  const poolSize = config.limits.maxCandidatePool;

  // 1. Tentar busca Innertube (estratégia Senna) ou HTML primária
  let candidates = await searchYouTubeInnertube(searchQuery, poolSize);
  if (!candidates || candidates.length === 0) {
    candidates = await searchYouTubeHttp(searchQuery, poolSize);
  }

  // 2. Se falhar, fallback para yt-dlp
  if (!candidates || candidates.length === 0) {
    console.log('[SEARCH] Busca HTTP primária sem resultados. A usar fallback yt-dlp...');
    candidates = await searchYouTubeYtdlp(searchQuery, poolSize);
  }

  // 3. Ordenar pelo motor de relevância sem adulterar os títulos
  const ranked = rankCandidates(candidates, rawQuery, parsed.coreQuery);

  // 4. Retornar até maxResults reais
  return ranked.slice(0, maxResults).map((item, idx) => ({
    ...item,
    index: idx + 1
  }));
}

module.exports = {
  searchMusic,
  parseSearchQuery,
  rankCandidates,
  detectVersionCategory,
  formatDuration,
  searchYouTubeInnertube,
  searchYouTubeHttp,
  searchYouTubeYtdlp
};
