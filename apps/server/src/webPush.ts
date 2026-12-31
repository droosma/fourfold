import { base64url } from './cookies.js';

const encoder = new TextEncoder();

export function fromBase64url(text: string): Uint8Array {
  const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const joined = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let at = 0;
  for (const part of parts) {
    joined.set(part, at);
    at += part.length;
  }
  return joined;
}

const ECDH = { name: 'ECDH', namedCurve: 'P-256' } as const;
const ECDSA = { name: 'ECDSA', namedCurve: 'P-256' } as const;

function jwk(publicKey: string, d: string): JsonWebKey {
  const point = fromBase64url(publicKey);
  if (point.length !== 65 || point[0] !== 4) {
    throw new Error('not an uncompressed P-256 point');
  }
  return {
    kty: 'EC',
    crv: 'P-256',
    x: base64url(point.subarray(1, 33)),
    y: base64url(point.subarray(33)),
    d,
  };
}

async function hkdf(
  salt: Uint8Array,
  secret: Uint8Array,
  info: Uint8Array,
  length: number,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  const params = { name: 'HKDF', hash: 'SHA-256', salt, info };
  return new Uint8Array(await crypto.subtle.deriveBits(params, key, length * 8));
}

export type Sender = { publicKey: string; privateKey: string; salt: string };

async function newSender(): Promise<Sender> {
  const pair = (await crypto.subtle.generateKey(ECDH, true, ['deriveBits'])) as CryptoKeyPair;
  const raw = (await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer;
  const secret = (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey;
  return {
    publicKey: base64url(new Uint8Array(raw)),
    privateKey: secret.d!,
    salt: base64url(crypto.getRandomValues(new Uint8Array(16))),
  };
}

export const MAX_TEXT_BYTES = 3993;

export async function encryptMessage(
  text: string,
  { p256dh, auth }: { p256dh: string; auth: string },
  sender?: Sender,
): Promise<Uint8Array> {
  const plain = encoder.encode(text);
  if (plain.length > MAX_TEXT_BYTES) {
    throw new Error(`the text of a message is longer than ${MAX_TEXT_BYTES} bytes`);
  }
  const from = sender ?? (await newSender());
  const salt = fromBase64url(from.salt);
  const senderPoint = fromBase64url(from.publicKey);
  const receiverPoint = fromBase64url(p256dh);
  const ownKey = await crypto.subtle.importKey(
    'jwk',
    jwk(from.publicKey, from.privateKey),
    ECDH,
    false,
    ['deriveBits'],
  );
  const theirKey = await crypto.subtle.importKey('raw', receiverPoint, ECDH, false, []);
  const agreement = { name: 'ECDH', public: theirKey } as unknown as SubtleCryptoDeriveKeyAlgorithm;
  const shared = new Uint8Array(await crypto.subtle.deriveBits(agreement, ownKey, 256));
  const keyInfo = concat(encoder.encode('WebPush: info\0'), receiverPoint, senderPoint);
  const input = await hkdf(fromBase64url(auth), shared, keyInfo, 32);
  const key = await hkdf(salt, input, encoder.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, input, encoder.encode('Content-Encoding: nonce\0'), 12);
  const aes = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
  const lastRecordDelimiter = new Uint8Array([2]);
  const sealed = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce },
    aes,
    concat(plain, lastRecordDelimiter),
  );
  const recordSize4096 = [0, 0, 16, 0];
  const header = concat(salt, new Uint8Array([...recordSize4096, senderPoint.length]), senderPoint);
  return concat(header, new Uint8Array(sealed));
}

export type VapidKeys = { publicKey: string; privateKey: string; contact: string };

const VAPID_LIFETIME_S = 12 * 60 * 60;

export async function vapidAuthorization(
  endpoint: string,
  { publicKey, privateKey, contact }: VapidKeys,
  now: number,
): Promise<string> {
  const part = (value: object) => base64url(encoder.encode(JSON.stringify(value)));
  const claims = {
    aud: new URL(endpoint).origin,
    exp: Math.floor(now / 1000) + VAPID_LIFETIME_S,
    sub: contact,
  };
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part(claims)}`;
  const key = await crypto.subtle.importKey('jwk', jwk(publicKey, privateKey), ECDSA, false, [
    'sign',
  ]);
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    encoder.encode(unsigned),
  );
  return `vapid t=${unsigned}.${base64url(new Uint8Array(signature))}, k=${publicKey}`;
}
