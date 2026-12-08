'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const {
  DEFAULT_GEMINI_MODEL,
  GEMINI_ERROR_CODES,
  getGeminiConfig,
  hasGeminiKey,
  generateGeminiText,
  askGemini
} = require('../src/geminiService');

test('GEMINI 1: Configuração e modelo padrão gemini-3.8-flash via .env', () => {
  const prevModel = process.env.GEMINI_MODEL;
  delete process.env.GEMINI_MODEL;
  assert.strictEqual(DEFAULT_GEMINI_MODEL, 'gemini-3.8-flash');
  assert.strictEqual(getGeminiConfig().model, 'gemini-3.8-flash');
  process.env.GEMINI_MODEL = 'gemini-2.5-flash';
  assert.strictEqual(getGeminiConfig().model, 'gemini-2.5-flash');
  if (prevModel === undefined) delete process.env.GEMINI_MODEL;
  else process.env.GEMINI_MODEL = prevModel;
});

test('GEMINI 2: Chave ausente não bloqueia e devolve aviso claro', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = '';
  try {
    assert.strictEqual(hasGeminiKey(), false);
    const msg = await askGemini('Olá, tudo bem?');
    assert.strictEqual(msg, 'A IA ainda não está configurada.');
    await assert.rejects(
      () => generateGeminiText({ prompt: 'teste' }),
      (err) => err.geminiCode === GEMINI_ERROR_CODES.MISSING_KEY
    );
  } finally {
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
  }
});

test('GEMINI 3: Tratamento de chave inválida (HTTP 401/403) sem retries', async () => {
  let calls = 0;
  const mockClient = {
    models: {
      generateContent: async () => {
        calls++;
        const err = new Error('API_KEY_INVALID');
        err.status = 401;
        throw err;
      }
    }
  };
  const msg = await askGemini('Teste chave inválida', { apiKey: 'fake-invalid-key', client: mockClient });
  assert.strictEqual(calls, 1);
  assert.ok(msg.includes('chave da IA não foi aceite'));
});

test('GEMINI 4: Chamada simples e proteção contra resposta vazia', async () => {
  let seenReq = null;
  const mockClient = {
    models: {
      generateContent: async (req) => {
        seenReq = req;
        return { text: 'Olá! Sou o EXIT 8.' };
      }
    }
  };
  const reply = await askGemini('Quem és tu?', { apiKey: 'mock-key', client: mockClient });
  assert.strictEqual(reply, 'Olá! Sou o EXIT 8.');
  assert.strictEqual(seenReq.model, getGeminiConfig().model);
  assert.ok(seenReq.config.systemInstruction.includes('EXIT 8'));

  const emptyClient = {
    models: { generateContent: async () => ({ text: '   ' }) }
  };
  await assert.rejects(
    () => generateGeminiText({ prompt: 'teste vazio', maxRetries: 0 }, { apiKey: 'mock-key', client: emptyClient }),
    (err) => err.geminiCode === GEMINI_ERROR_CODES.EMPTY_RESPONSE
  );
});

test('GEMINI 5: Modo JSON para quizzes e prevenção de chamadas duplicadas', async () => {
  let calls = 0;
  const mockClient = {
    models: {
      generateContent: async (req) => {
        calls++;
        await new Promise(r => setTimeout(r, 30));
        assert.strictEqual(req.config.responseMimeType, 'application/json');
        return { text: '{"questions":[{"question":"2+2?","options":{"A":"3","B":"4","C":"5","D":"6"},"answer":"B"}]}' };
      }
    }
  };

  const [r1, r2] = await Promise.all([
    generateGeminiText({ prompt: 'quiz', responseMimeType: 'application/json', dedupeKey: 'dup-1' }, { apiKey: 'mock-key', client: mockClient }),
    generateGeminiText({ prompt: 'quiz', responseMimeType: 'application/json', dedupeKey: 'dup-1' }, { apiKey: 'mock-key', client: mockClient })
  ]);
  assert.strictEqual(calls, 1, 'Chamadas simultâneas idênticas devem ser deduplicadas');
  assert.strictEqual(r1, r2);
  const parsed = JSON.parse(r1);
  assert.strictEqual(parsed.questions[0].answer, 'B');
});

test('GEMINI 6: Tratamento de timeout controlado', async () => {
  const slowClient = {
    models: {
      generateContent: ({ config }) => new Promise((_, reject) => {
        config.abortSignal.addEventListener('abort', () => {
          const e = new Error('Aborted');
          e.name = 'AbortError';
          reject(e);
        });
      })
    }
  };

  const msg = await askGemini('Teste timeout', {
    apiKey: 'mock-key',
    client: {
      models: {
        generateContent: async ({ config }) => {
          const e = new Error('The operation was aborted');
          e.name = 'AbortError';
          throw e;
        }
      }
    }
  });
  assert.ok(msg.includes('demorou demasiado'));

  await assert.rejects(
    () => generateGeminiText({ prompt: 'slow', timeoutMs: 25, maxRetries: 0 }, { apiKey: 'mock-key', client: slowClient }),
    (err) => err.geminiCode === GEMINI_ERROR_CODES.TIMEOUT
  );
});

test('GEMINI 7: Tratamento de HTTP 429 e 503 com retries limitados', async () => {
  let calls429 = 0;
  const client429 = {
    models: {
      generateContent: async () => {
        calls429++;
        const e = new Error('RESOURCE_EXHAUSTED');
        e.status = 429;
        throw e;
      }
    }
  };
  const msg429 = await askGemini('Teste 429', { apiKey: 'mock-key', client: client429 });
  assert.strictEqual(calls429, 3, 'Deve tentar 1 vez + 2 retries');
  assert.ok(msg429.includes('limite de quota'));

  let calls503 = 0;
  const client503 = {
    models: {
      generateContent: async () => {
        calls503++;
        const e = new Error('UNAVAILABLE');
        e.status = 503;
        throw e;
      }
    }
  };
  const msg503 = await askGemini('Teste 503', { apiKey: 'mock-key', client: client503 });
  assert.strictEqual(calls503, 3, 'Deve tentar 1 vez + 2 retries');
  assert.ok(msg503.includes('temporariamente indisponível'));
});

test('GEMINI 8: Nenhuma referência ativa ao Groq em src/ ou package.json', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.ok(!pkg.dependencies['groq-sdk'], 'groq-sdk não deve existir em package.json');
  assert.ok(pkg.dependencies['@google/genai'], '@google/genai deve existir em package.json');

  const srcDir = path.join(__dirname, '..', 'src');
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.js')) {
        const content = fs.readFileSync(full, 'utf8');
        assert.ok(!/groq-sdk|askGroq|GROQ_API_KEY/i.test(content), `Referência Groq encontrada em ${full}`);
      }
    }
  };
  walk(srcDir);
});
