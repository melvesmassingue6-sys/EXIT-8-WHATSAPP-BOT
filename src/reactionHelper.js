/**
 * EXIT 8 — Controlador leve e não bloqueante de reacções automáticas (⏳ / ✅ / ❌)
 */

function createReactionController(msg) {
  let settled = false;

  const fire = (emoji) => {
    try {
      if (msg && typeof msg.react === 'function') {
        void Promise.resolve(msg.react(emoji)).catch(() => {});
      }
    } catch {}
  };

  return {
    start() {
      if (!settled) fire('⏳');
    },
    success() {
      if (settled) return;
      settled = true;
      fire('✅');
    },
    fail() {
      if (settled) return;
      settled = true;
      fire('❌');
    }
  };
}

module.exports = { createReactionController };
