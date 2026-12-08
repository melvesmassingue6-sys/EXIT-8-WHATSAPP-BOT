'use strict';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function makeError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

async function readLimitedBody(response, maxBytes) {
  const declaredSize = Number(response.headers.get('content-length') || 0);

  if (declaredSize > maxBytes) {
    throw makeError('IMAGE_TOO_LARGE', 'Imagem demasiado grande.');
  }

  if (!response.body || typeof response.body.getReader !== 'function') {
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > maxBytes) {
      throw makeError('IMAGE_TOO_LARGE', 'Imagem demasiado grande.');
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
        throw makeError('IMAGE_TOO_LARGE', 'Imagem demasiado grande.');
      }

      chunks.push(Buffer.from(value));
    }
  } finally {
    try { reader.releaseLock(); } catch {}
  }

  return Buffer.concat(chunks, total);
}

function imageVariants(pin) {
  const images = pin?.media?.images;
  if (!images || typeof images !== 'object') return [];

  return ['600x', '400x300', '1200x', '150x150']
    .map(size => images[size]?.url)
    .filter(url => typeof url === 'string' && url.startsWith('https://'));
}

async function downloadPinImage(url) {
  const parsed = new URL(url);

  if (
    parsed.protocol !== 'https:' ||
    !(parsed.hostname === 'pinimg.com' || parsed.hostname.endsWith('.pinimg.com'))
  ) {
    throw makeError('IMAGE_HOST', 'Hospedagem de imagem não permitida.');
  }

  const response = await fetch(url, {
    signal: AbortSignal.timeout(10000),
    headers: { Accept: 'image/jpeg, image/png, image/webp, image/gif' }
  });

  if (!response.ok) {
    throw makeError('IMAGE_HTTP', `Falha ao descarregar imagem: HTTP ${response.status}.`);
  }

  const mimetype = (response.headers.get('content-type') || '')
    .split(';')[0].trim().toLowerCase();

  if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(mimetype)) {
    throw makeError('IMAGE_TYPE', 'Formato de imagem não suportado.');
  }

  const buffer = await readLimitedBody(response, MAX_IMAGE_BYTES);
  if (!buffer.length) {
    throw makeError('IMAGE_EMPTY', 'Imagem vazia.');
  }

  const extension = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif'
  }[mimetype];

  return {
    buffer,
    mimetype,
    filename: `pinterest.${extension}`
  };
}

async function searchPinterestImages(query, count) {
  const token = String(process.env.PINTEREST_ACCESS_TOKEN || '').trim();

  if (!token) {
    throw makeError('MISSING_TOKEN', 'Falta configurar PINTEREST_ACCESS_TOKEN.');
  }

  const endpoint = new URL('https://api.pinterest.com/v5/search/partner/pins');
  endpoint.searchParams.set('term', query);
  endpoint.searchParams.set('country_code', 'MZ');
  endpoint.searchParams.set('locale', 'pt');
  endpoint.searchParams.set('limit', String(count));

  let response;
  try {
    response = await fetch(endpoint, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(15000)
    });
  } catch (error) {
    throw makeError('NETWORK', `Falha de ligação à API do Pinterest: ${error.message}`);
  }

  if (response.status === 401 || response.status === 403) {
    throw makeError(
      'API_ACCESS',
      'A API recusou o acesso. Confirma o token e se a tua aplicação tem acesso à pesquisa de Pins.'
    );
  }

  if (response.status === 429) {
    throw makeError('RATE_LIMIT', 'A API do Pinterest limitou temporariamente as pesquisas.');
  }

  if (!response.ok) {
    throw makeError('API_HTTP', `A API do Pinterest respondeu HTTP ${response.status}.`);
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw makeError('API_RESPONSE', 'A API devolveu uma resposta inválida.');
  }

  const pins = Array.isArray(payload.items) ? payload.items : [];
  const results = [];

  for (const pin of pins) {
    if (results.length >= count) break;
    if (pin?.media?.media_type === 'video') continue;

    const candidates = imageVariants(pin);
    let image = null;

    for (const imageUrl of candidates) {
      try {
        image = await downloadPinImage(imageUrl);
        break;
      } catch (error) {
        if (error.code !== 'IMAGE_TOO_LARGE') {
          // Tenta outra variante, por exemplo a imagem de menor resolução.
        }
      }
    }

    if (!image) continue;

    const id = String(pin.id || '');
    results.push({
      ...image,
      title: String(pin.title || pin.alt_text || pin.description || 'Foto do Pinterest')
        .replace(/\s+/g, ' ').trim().slice(0, 150),
      pinUrl: /^\d+$/.test(id)
        ? `https://www.pinterest.com/pin/${id}/`
        : 'https://www.pinterest.com/'
    });
  }

  return results;
}

module.exports = { searchPinterestImages };
