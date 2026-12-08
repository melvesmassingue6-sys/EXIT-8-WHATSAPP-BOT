'use strict';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
const CONCURRENCY_LIMIT = 2;
const USER_AGENT = 'EXIT8-WhatsApp-Bot/1.0 (https://github.com/riki-nation; contact@riki-nation.local)';

// Cache em memória de buscas recentes com TTL de 10 minutos
const searchCache = new Map();
const CACHE_TTL_MS = 10 * 60 * 1000;

setInterval(() => {
  const now = Date.now();
  for (const [key, item] of searchCache.entries()) {
    if (now - item.timestamp > CACHE_TTL_MS) {
      searchCache.delete(key);
    }
  }
}, 60 * 1000).unref();

function makeError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function sanitizeText(str) {
  if (!str || typeof str !== 'string') return '';
  return str.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

/**
 * Lê o corpo da resposta HTTP limitando ao tamanho máximo de 5MB.
 */
async function readLimitedBody(response, maxBytes) {
  const declaredSize = Number(response.headers.get('content-length') || 0);
  if (declaredSize > maxBytes) {
    throw makeError('IMAGE_TOO_LARGE', 'Imagem excede o limite de 5MB.');
  }

  if (!response.body || typeof response.body.getReader !== 'function') {
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > maxBytes) {
      throw makeError('IMAGE_TOO_LARGE', 'Imagem excede o limite de 5MB.');
    }
    return buffer;
  }

  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      total += value.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel(); } catch {}
        throw makeError('IMAGE_TOO_LARGE', 'Imagem excede o limite de 5MB.');
      }

      chunks.push(Buffer.from(value));
    }
  } finally {
    try { reader.releaseLock(); } catch {}
  }

  return Buffer.concat(chunks, total);
}

/**
 * Descarrega uma imagem a partir de uma URL validando tipo e tamanho máximo.
 */
async function downloadImage(url) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw makeError('INVALID_PROTOCOL', 'Protocolo não suportado.');
  }

  const response = await fetch(url, {
    signal: AbortSignal.timeout(10000),
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'image/jpeg, image/png, image/webp, image/gif'
    }
  });

  if (!response.ok) {
    throw makeError('IMAGE_HTTP', `Falha ao transferir imagem: HTTP ${response.status}`);
  }

  const mimetype = (response.headers.get('content-type') || '')
    .split(';')[0].trim().toLowerCase();

  const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
  if (!allowedTypes.includes(mimetype)) {
    throw makeError('IMAGE_TYPE', `Formato não suportado: ${mimetype}`);
  }

  const buffer = await readLimitedBody(response, MAX_IMAGE_BYTES);
  if (!buffer.length) {
    throw makeError('IMAGE_EMPTY', 'Imagem vazia recebida.');
  }

  const extensionMap = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif'
  };

  return {
    buffer,
    mimetype,
    filename: `exit8_img_${Date.now()}.${extensionMap[mimetype] || 'jpg'}`
  };
}

/**
 * Busca de imagens no Wikimedia Commons via MediaWiki Action API.
 */
async function searchWikimediaCommons(query, count, offset = 0) {
  const endpoint = new URL('https://commons.wikimedia.org/w/api.php');
  endpoint.searchParams.set('action', 'query');
  endpoint.searchParams.set('generator', 'search');
  endpoint.searchParams.set('gsrsearch', query);
  endpoint.searchParams.set('gsrnamespace', '6'); // Apenas Ficheiros/Imagens
  endpoint.searchParams.set('gsrlimit', String(Math.min(count * 2, 15)));
  if (offset > 0) {
    endpoint.searchParams.set('gsroffset', String(offset));
  }
  endpoint.searchParams.set('prop', 'imageinfo');
  endpoint.searchParams.set('iiprop', 'url|size|mime|extmetadata');
  endpoint.searchParams.set('iiurlwidth', '800'); // Miniatura otimizada para WhatsApp
  endpoint.searchParams.set('format', 'json');

  let response;
  try {
    response = await fetch(endpoint.toString(), {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(15000)
    });
  } catch (err) {
    console.warn('[IMG] Wikimedia Commons falhou ou deu timeout:', err.message);
    return [];
  }

  if (!response.ok) {
    console.warn(`[IMG] Wikimedia Commons respondeu HTTP ${response.status}`);
    return [];
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    return [];
  }

  if (!payload.query || !payload.query.pages) return [];

  const pages = Object.values(payload.query.pages);
  const items = [];

  for (const page of pages) {
    const info = Array.isArray(page.imageinfo) ? page.imageinfo[0] : null;
    if (!info) continue;

    const mime = String(info.mime || '').toLowerCase();
    if (mime.includes('audio') || mime.includes('video') || mime.includes('ogg') || mime.includes('pdf')) {
      continue;
    }

    const thumbUrl = info.thumburl || info.url;
    if (!thumbUrl || typeof thumbUrl !== 'string') continue;

    const meta = info.extmetadata || {};
    const rawTitle = (page.title || '').replace(/^File:/i, '').replace(/\.[^/.]+$/, '');
    const cleanTitle = sanitizeText(rawTitle) || 'Imagem Wikimedia';
    const author = sanitizeText(meta.Artist?.value) || sanitizeText(meta.Credit?.value) || 'Wikimedia Commons';
    const license = sanitizeText(meta.LicenseShortName?.value) || 'Licença Aberta / Domínio Público';
    const pageUrl = info.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title || '')}`;

    items.push({
      title: cleanTitle.slice(0, 80),
      url: thumbUrl,
      author: author.slice(0, 60),
      license: license.slice(0, 40),
      pageUrl,
      source: 'Wikimedia Commons'
    });
  }

  return items;
}

/**
 * Busca de imagens no Openverse (fonte secundária / fallback).
 */
async function searchOpenverse(query, count, page = 1) {
  const endpoint = new URL('https://api.openverse.org/v1/images/');
  endpoint.searchParams.set('q', query);
  endpoint.searchParams.set('page_size', String(Math.min(count * 2, 10)));
  endpoint.searchParams.set('page', String(page));

  let response;
  try {
    response = await fetch(endpoint.toString(), {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(15000)
    });
  } catch (err) {
    console.warn('[IMG] Openverse falhou ou deu timeout:', err.message);
    return [];
  }

  if (!response.ok) {
    console.warn(`[IMG] Openverse respondeu HTTP ${response.status}`);
    return [];
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    return [];
  }

  const results = Array.isArray(payload.results) ? payload.results : [];
  const items = [];

  for (const item of results) {
    const thumbUrl = item.thumbnail || item.url;
    if (!thumbUrl || typeof thumbUrl !== 'string') continue;

    const cleanTitle = sanitizeText(item.title) || 'Imagem Openverse';
    const author = sanitizeText(item.creator) || 'Desconhecido';
    const license = sanitizeText(item.license ? `${item.license.toUpperCase()} ${item.license_version || ''}` : 'Licença Aberta');
    const pageUrl = item.foreign_landing_url || item.url || 'https://openverse.org/';

    items.push({
      title: cleanTitle.slice(0, 80),
      url: thumbUrl,
      author: author.slice(0, 60),
      license: license.slice(0, 40),
      pageUrl,
      source: 'Openverse'
    });
  }

  return items;
}

/**
 * Processador de downloads com concorrência limitada (máx 2 simultâneos).
 */
async function downloadImagesWithConcurrency(candidates, targetCount, limit = CONCURRENCY_LIMIT) {
  const downloaded = [];
  let index = 0;

  async function worker() {
    while (index < candidates.length && downloaded.length < targetCount) {
      const currentIndex = index++;
      const candidate = candidates[currentIndex];
      try {
        const fileData = await downloadImage(candidate.url);
        downloaded.push({
          ...candidate,
          ...fileData
        });
      } catch (err) {
        // Se uma imagem falhar ou for muito grande, ignora e tenta as restantes
        console.warn(`[IMG] Download falhou para '${candidate.title}': ${err.message}`);
      }
    }
  }

  const workers = [];
  for (let i = 0; i < Math.min(limit, candidates.length); i++) {
    workers.push(worker());
  }

  await Promise.all(workers);
  return downloaded.slice(0, targetCount);
}

/**
 * Função principal para pesquisar e descarregar até 5 imagens.
 */
async function searchImages(query, requestedCount = 5, offset = 0) {
  const cleanQuery = String(query || '').trim();
  if (!cleanQuery) {
    throw makeError('EMPTY_QUERY', 'Escreve o que pretendes procurar.');
  }

  const count = Math.min(Math.max(Number(requestedCount) || 5, 1), 5);
  const cacheKey = `${cleanQuery.toLowerCase()}::${count}::${offset}`;

  // Verifica cache recente
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return cached.results;
  }

  // 1. Pesquisa Wikimedia Commons (principal)
  let candidates = await searchWikimediaCommons(cleanQuery, count, offset);

  // 2. Se necessário, completa com Openverse (secundária)
  if (candidates.length < count) {
    const needed = count - candidates.length;
    const page = Math.floor(offset / 5) + 1;
    const openverseCandidates = await searchOpenverse(cleanQuery, needed, page);

    const existingUrls = new Set(candidates.map(c => c.url));
    for (const ov of openverseCandidates) {
      if (!existingUrls.has(ov.url)) {
        candidates.push(ov);
        existingUrls.add(ov.url);
      }
    }
  }

  if (!candidates.length) {
    return [];
  }

  // 3. Download controlado com concorrência máxima de 2
  const results = await downloadImagesWithConcurrency(candidates, count, CONCURRENCY_LIMIT);

  // Salva na cache se encontrou resultados
  if (results.length > 0) {
    searchCache.set(cacheKey, {
      results,
      timestamp: Date.now()
    });
  }

  return results;
}

module.exports = {
  searchImages,
  searchWikimediaCommons,
  searchOpenverse,
  downloadImage,
  MAX_IMAGE_BYTES
};
