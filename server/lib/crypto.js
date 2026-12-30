import crypto from 'node:crypto';

const SCRYPT_KEYLEN = 64;
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1 };

/**
 * Generates a salted scrypt hash in format: scrypt:<salt_hex>:<hash_hex>
 */
export function hashPasscode(passcode) {
  if (typeof passcode !== 'string' || passcode.length === 0) {
    throw new Error('Passcode must be a non-empty string.');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, SCRYPT_KEYLEN, SCRYPT_OPTIONS).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

/**
 * Constant-time verification of a plaintext passcode against a stored scrypt hash.
 */
export function verifyPasscode(passcode, storedHash) {
  if (typeof passcode !== 'string' || typeof storedHash !== 'string') {
    return false;
  }
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex || !/^[0-9a-f]+$/i.test(expectedHex)) {
    return false;
  }
  try {
    const derived = crypto.scryptSync(passcode, salt, SCRYPT_KEYLEN, SCRYPT_OPTIONS);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

/**
 * Signs a session payload using HMAC-SHA256.
 */
export function signSessionToken(payload, secret) {
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', secret)
    .update(data)
    .digest('base64url');
  return `${data}.${signature}`;
}

/**
 * Verifies an HMAC-SHA256 signed session token and checks expiry.
 */
export function verifySessionToken(token, secret) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, signature] = parts;
  if (!data || !signature) return null;

  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(data)
    .digest('base64url');

  const sigBuf = Buffer.from(signature, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (!payload || typeof payload.exp !== 'number' || Date.now() > payload.exp) {
      return null;
    }
    if (payload.role !== 'admin' && payload.role !== 'user') {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

/**
 * Validates image file magic bytes so spoofed MIME types are rejected.
 */
export function detectImageExtension(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'png';
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpg';
  }
  // GIF: 47 49 46 38
  if (
    buffer[0] === 0x47 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x38
  ) {
    return 'gif';
  }
  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  // MP4: ....ftyp
  if (buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    return 'mp4';
  }
  // WebM: 1A 45 DF A3
  if (
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3
  ) {
    return 'webm';
  }
  return null;
}

/**
 * Validates audio file magic bytes so spoofed MIME types are rejected.
 * Supports MP3 (ID3 or MPEG frame sync), WAV, OGG, and M4A/AAC (ftyp / ADTS).
 */
export function detectAudioExtension(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  // MP3 with ID3 tag (or leading zero padding before ID3 / frame sync)
  if (buffer.subarray(0, 3).toString('ascii') === 'ID3') return 'mp3';
  const head = buffer.subarray(0, Math.min(buffer.length, 4096));
  if (head.includes(Buffer.from('ID3', 'ascii'))) return 'mp3';
  // MP3 raw frame sync (FF FB / FF F3 / FF F2 / FF E0..FF)
  if (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0) {
    if ((buffer[1] & 0xf6) === 0xf0) return 'aac';
    return 'mp3';
  }
  // WAV: RIFF....WAVE
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WAVE'
  ) {
    return 'wav';
  }
  // OGG: OggS
  if (buffer.subarray(0, 4).toString('ascii') === 'OggS') return 'ogg';
  // M4A / MP4 audio: ....ftyp
  if (buffer.subarray(4, 8).toString('ascii') === 'ftyp') return 'm4a';
  // FLAC: fLaC
  if (buffer.subarray(0, 4).toString('ascii') === 'fLaC') return 'flac';
  // WebM / Opus audio
  if (
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3
  ) {
    return 'webm';
  }
  return null;
}
