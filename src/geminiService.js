'use strict';

const { GoogleGenAI } = require('@google/genai');

const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';
const DEFAULT_TIMEOUT_MS = 25000;
const DEFAULT_MAX_RETRIES = 2;

const GEMINI_ERROR_CODES = {
  MISSING_KEY: 'GEMINI_MISSING_KEY',
  INVALID_KEY: 'GEMINI_INVALID_KEY',
  QUOTA_EXCEEDED: 'GEMINI_QUOTA_EXCEEDED',
  UNAVAILABLE: 'GEMINI_UNAVAILABLE',
  TIMEOUT: 'GEMINI_TIMEOUT',
  EMPTY_RESPONSE: 'GEMINI_EMPTY_RESPONSE',
  API_ERROR: 'GEMINI_API_ERROR'
};

const inFlightRequests = new Map();
let cachedClient = null;
let cachedKey = '';

function getGeminiConfig() {
  return {
    apiKey: String(process.env.GEMINI_API_KEY || '').trim(),
    model: String(process.env.GEMINI_MODEL || '').trim() || DEFAULT_GEMINI_MODEL
  };
}

function hasGeminiKey() {
  return Boolean(getGeminiConfig().apiKey);
}

function getGeminiClient(apiKey) {
  if (!apiKey) return null;
  if (!cachedClient || cachedKey !== apiKey) {
    cachedClient = new GoogleGenAI({ vertexai: false, apiKey });
    cachedKey = apiKey;
  }
  return cachedClient;
}

function makeGeminiError(code, message) {
  const err = new Error(message);
  err.geminiCode = code;
  return err;
}

function classifyGeminiError(err) {
  if (err && err.geminiCode) return err;
  const status = Number(err?.status || err?.code || err?.response?.status || 0);
  const msg = String(err?.message || err || '');

  if (err?.name === 'AbortError' || /aborted|timeout|ETIMEDOUT/i.test(msg)) {
    return makeGeminiError(GEMINI_ERROR_CODES.TIMEOUT, 'Tempo limite excedido ao contactar a IA Gemini.');
  }
  if (status === 401 || status === 403 || /API_KEY_INVALID|invalid api key|permission denied|unauthorized/i.test(msg)) {
    return makeGeminiError(GEMINI_ERROR_CODES.INVALID_KEY, 'A chave da API Gemini não é válida ou não tem autorização.');
  }
  if (status === 429 || /RESOURCE_EXHAUSTED|quota|rate limit/i.test(msg)) {
    return makeGeminiError(GEMINI_ERROR_CODES.QUOTA_EXCEEDED, 'A quota da IA Gemini foi temporariamente atingida.');
  }
  if (status === 503 || status === 500 || /UNAVAILABLE|overloaded|service unavailable/i.test(msg)) {
    return makeGeminiError(GEMINI_ERROR_CODES.UNAVAILABLE, 'O serviço Google Gemini está temporariamente indisponível.');
  }
  return makeGeminiError(GEMINI_ERROR_CODES.API_ERROR, 'Não foi possível contactar a IA Gemini neste momento.');
}

function isRetryableError(classifiedErr) {
  return (
    classifiedErr.geminiCode === GEMINI_ERROR_CODES.QUOTA_EXCEEDED ||
    classifiedErr.geminiCode === GEMINI_ERROR_CODES.UNAVAILABLE ||
    classifiedErr.geminiCode === GEMINI_ERROR_CODES.TIMEOUT
  );
}

async function generateGeminiText(options = {}, deps = {}) {
  const cfg = getGeminiConfig();
  const apiKey = deps.apiKey !== undefined ? String(deps.apiKey || '').trim() : cfg.apiKey;
  const model = options.model || cfg.model;

  if (!apiKey) {
    throw makeGeminiError(GEMINI_ERROR_CODES.MISSING_KEY, 'A IA ainda não está configurada (GEMINI_API_KEY em falta).');
  }

  const prompt = String(options.prompt || '').trim();
  if (!prompt) {
    throw makeGeminiError(GEMINI_ERROR_CODES.EMPTY_RESPONSE, 'Pergunta vazia.');
  }

  const client = deps.client || getGeminiClient(apiKey);
  const timeoutMs = Number(options.timeoutMs || DEFAULT_TIMEOUT_MS);
  const maxRetries = options.maxRetries !== undefined ? Number(options.maxRetries) : DEFAULT_MAX_RETRIES;
  const dedupeKey = options.dedupeKey || `${model}:${options.responseMimeType || 'text'}:${prompt.slice(0, 180)}`;

  if (inFlightRequests.has(dedupeKey)) {
    return inFlightRequests.get(dedupeKey);
  }

  const execPromise = (async () => {
    let lastErr = null;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const genConfig = {
          abortSignal: controller.signal
        };
        if (options.systemInstruction) genConfig.systemInstruction = options.systemInstruction;
        if (options.temperature !== undefined) genConfig.temperature = options.temperature;
        if (options.maxOutputTokens !== undefined) genConfig.maxOutputTokens = options.maxOutputTokens;
        if (options.responseMimeType) genConfig.responseMimeType = options.responseMimeType;

        const response = await client.models.generateContent({
          model,
          contents: prompt,
          config: genConfig
        });

        const text = String(response?.text || '').trim();
        if (!text) {
          throw makeGeminiError(GEMINI_ERROR_CODES.EMPTY_RESPONSE, 'A IA devolveu uma resposta vazia.');
        }
        return text;
      } catch (err) {
        const classified = classifyGeminiError(err);
        lastErr = classified;
        if (!isRetryableError(classified) || attempt >= maxRetries) {
          throw classified;
        }
        const delayMs = 300 * (attempt + 1);
        await new Promise(r => setTimeout(r, delayMs));
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastErr || makeGeminiError(GEMINI_ERROR_CODES.API_ERROR, 'Falha desconhecida na IA.');
  })();

  inFlightRequests.set(dedupeKey, execPromise);
  try {
    return await execPromise;
  } finally {
    inFlightRequests.delete(dedupeKey);
  }
}

async function askGemini(question, deps = {}) {
  const clean = String(question || '').trim();
  if (!clean) return 'Escreve uma pergunta para eu responder.';
  const cfg = getGeminiConfig();
  const apiKey = deps.apiKey !== undefined ? String(deps.apiKey || '').trim() : cfg.apiKey;
  if (!apiKey) return 'A IA ainda não está configurada.';

  const prompt = clean.slice(0, 1500);
  try {
    const answer = await generateGeminiText({
      prompt,
      systemInstruction:
        'És o assistente inteligente do bot EXIT 8. Responde em português claro, de forma útil e amigável. ' +
        'Se não souberes, admite. Mantém as respostas concisas.',
      maxOutputTokens: 500,
      temperature: 0.7
    }, deps);
    return answer || 'Não consegui formular uma resposta. Tenta perguntar de outra forma.';
  } catch (err) {
    if (err.geminiCode === GEMINI_ERROR_CODES.MISSING_KEY) {
      return 'A IA ainda não está configurada.';
    }
    if (err.geminiCode === GEMINI_ERROR_CODES.QUOTA_EXCEEDED) {
      return '⏳ A IA atingiu temporariamente o limite de quota. Tenta novamente mais tarde.';
    }
    if (err.geminiCode === GEMINI_ERROR_CODES.INVALID_KEY) {
      console.error('[GEMINI] Chave API inválida ou não autorizada.');
      return '⚠️ A chave da IA não foi aceite. O administrador deve verificar a configuração.';
    }
    if (err.geminiCode === GEMINI_ERROR_CODES.UNAVAILABLE) {
      return '⚠️ O serviço da IA está temporariamente indisponível. Tenta novamente em instantes.';
    }
    if (err.geminiCode === GEMINI_ERROR_CODES.TIMEOUT) {
      return '⌛ A IA demorou demasiado a responder. Tenta novamente.';
    }
    console.error('[GEMINI] Erro:', err.geminiCode || err.message);
    return '⚠️ Não consegui contactar a IA neste momento. Tenta novamente mais tarde.';
  }
}

module.exports = {
  DEFAULT_GEMINI_MODEL,
  GEMINI_ERROR_CODES,
  getGeminiConfig,
  hasGeminiKey,
  generateGeminiText,
  askGemini
};
