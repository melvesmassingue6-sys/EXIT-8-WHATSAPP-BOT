/**
 * EXIT 8 — Normalização visual isolada para stickers (512x512)
 * Remove margens transparentes excessivas e barras pretas artificiais (letterbox/pillarbox),
 * garante canal alfa RGBA antes do padding transparente e mantém enquadramento estável.
 */

const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

function parseUnionCrop(stderrText, iw, ih) {
  const matches = [...String(stderrText || '').matchAll(/crop=(-?\d+):(-?\d+):(-?\d+):(-?\d+)/g)];
  let minX = iw;
  let minY = ih;
  let maxX2 = 0;
  let maxY2 = 0;
  let valid = false;

  for (const m of matches) {
    const w = Number(m[1]);
    const h = Number(m[2]);
    const x = Number(m[3]);
    const y = Number(m[4]);
    if (w > 0 && h > 0 && x >= 0 && y >= 0 && x + w <= iw + 2 && y + h <= ih + 2) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX2 = Math.max(maxX2, Math.min(iw, x + w));
      maxY2 = Math.max(maxY2, Math.min(ih, y + h));
      valid = true;
    }
  }

  if (!valid) return null;
  const uw = maxX2 - minX;
  const uh = maxY2 - minY;
  if (uw < 16 || uh < 16) return null;
  return { w: uw, h: uh, x: minX, y: minY };
}

function isSymmetricLetterboxOrPillarbox(box, iw, ih) {
  const left = box.x;
  const right = iw - (box.x + box.w);
  const top = box.y;
  const bottom = ih - (box.y + box.h);

  const hasLetterbox = top > 6 && bottom > 6 && box.h >= ih * 0.35;
  const hasPillarbox = left > 6 && right > 6 && box.w >= iw * 0.35;
  return hasLetterbox || hasPillarbox;
}

async function detectUnionStickerCrop(ffmpegPath, ffprobePath, inputPath, options = {}) {
  const isAnimated = Boolean(options.isAnimated);
  const durationStr = options.durationStr || '7.0';

  try {
    const { stdout: probeOut } = await execFileAsync(
      ffprobePath || 'ffprobe',
      ['-v', 'quiet', '-print_format', 'json', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,pix_fmt', inputPath],
      { timeout: 10000, maxBuffer: 1024 * 1024 }
    );
    const stream = (JSON.parse(probeOut || '{}').streams || [])[0];
    const iw = Number(stream?.width || 0);
    const ih = Number(stream?.height || 0);
    if (!iw || !ih) return null;
    const pixFmt = String(stream?.pix_fmt || '').toLowerCase();
    const hasAlphaChannel = /rgba|bgra|argb|abgr|yuva|pal8/.test(pixFmt);

    const runDetect = async (vf) => {
      const args = ['-nostdin', '-threads', '2', ...(isAnimated ? ['-t', durationStr] : []), '-i', inputPath, '-vf', vf, '-f', 'null', '-'];
      try {
        const res = await execFileAsync(ffmpegPath || 'ffmpeg', args, { timeout: 15000, maxBuffer: 4 * 1024 * 1024 });
        return parseUnionCrop(res.stderr, iw, ih);
      } catch (err) {
        return parseUnionCrop(err?.stderr || '', iw, ih);
      }
    };

    // 1. Deteção de margens transparentes (apenas quando a mídia realmente possui canal alfa)
    if (!isAnimated || hasAlphaChannel) {
      const alphaVf = isAnimated
        ? 'fps=2,format=rgba,alphaextract,cropdetect=limit=10:round=2:reset=0:skip=0'
        : 'format=rgba,alphaextract,cropdetect=limit=10:round=2:reset=0:skip=0';
      const alphaBox = await runDetect(alphaVf);
      if (alphaBox && (alphaBox.w < iw - 4 || alphaBox.h < ih - 4)) {
        return `crop=${alphaBox.w}:${alphaBox.h}:${alphaBox.x}:${alphaBox.y}`;
      }
    }

    // 2. Deteção conservadora de barras pretas artificiais (fps=2 em animados reduz tempo de ~20s para ~1s)
    const blackVf = isAnimated
      ? 'fps=2,cropdetect=limit=18:round=2:reset=0:skip=0'
      : 'cropdetect=limit=12:round=2:reset=0:skip=0';
    const blackBox = await runDetect(blackVf);
    if (blackBox && isSymmetricLetterboxOrPillarbox(blackBox, iw, ih)) {
      return `crop=${blackBox.w}:${blackBox.h}:${blackBox.x}:${blackBox.y}`;
    }

    return null;
  } catch {
    return null;
  }
}

function buildStickerFilterChain(options = {}) {
  const {
    cropExpr = null,
    targetContentSize = 486,
    canvasSize = 512,
    fps = null,
    workSize = null
  } = options;

  const parts = [];
  if (fps) parts.push(`fps=${fps}`);
  if (cropExpr) parts.push(cropExpr);

  const scaleFlags = fps ? 'bilinear' : 'lanczos';
  if (workSize && workSize < targetContentSize) {
    parts.push(`scale=${workSize}:${workSize}:force_original_aspect_ratio=decrease:flags=${scaleFlags}`);
    parts.push(`scale=${targetContentSize}:${targetContentSize}:force_original_aspect_ratio=decrease:flags=bilinear`);
  } else {
    parts.push(`scale=${targetContentSize}:${targetContentSize}:force_original_aspect_ratio=decrease:flags=${scaleFlags}`);
  }

  // Obrigatório: converter para RGBA antes de aplicar pad com alfa 0x00000000
  parts.push('format=rgba');
  parts.push(`pad=${canvasSize}:${canvasSize}:(ow-iw)/2:(oh-ih)/2:color=0x00000000`);

  return parts.join(',');
}

module.exports = {
  detectUnionStickerCrop,
  buildStickerFilterChain
};
