import path from 'node:path';

function hasCjk(text) {
  return /[\u3400-\u9fff]/u.test(text);
}

function looksLikeLatin1Mojibake(text) {
  return /[\u0080-\u009f\u00c0-\u00ff]/u.test(text);
}

export function decodeMaybeMojibake(text) {
  if (!text || typeof text !== 'string' || !looksLikeLatin1Mojibake(text)) {
    return text;
  }

  const decoded = Buffer.from(text, 'latin1').toString('utf8');
  if (decoded.includes('\uFFFD')) return text;
  if (hasCjk(decoded) && !hasCjk(text)) return decoded;
  return decoded.length <= text.length && decoded !== text ? decoded : text;
}

export function normalizeUploadedFileName(rawName, fallback = 'download.bin') {
  const decoded = decodeMaybeMojibake(String(rawName || fallback));
  const baseName = path.basename(decoded.replace(/\\/g, '/')).trim();
  return baseName || fallback;
}
