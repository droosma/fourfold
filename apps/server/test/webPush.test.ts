import { describe, expect, it } from 'vitest';

import { base64url } from '../src/cookies.js';
import {
  MAX_TEXT_BYTES,
  encryptMessage,
  fromBase64url,
  vapidAuthorization,
} from '../src/webPush.js';

const encoder = new TextEncoder();
const P256 = { name: 'ECDSA', namedCurve: 'P-256' } as const;

const receiver = {
  p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
};

async function newKeys() {
  const pair = (await crypto.subtle.generateKey(P256, true, ['sign', 'verify'])) as CryptoKeyPair;
  const raw = (await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer;
  const secret = (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey;
  return {
    publicKey: base64url(new Uint8Array(raw)),
    privateKey: secret.d!,
    contact: 'mailto:push@example.com',
  };
}

async function read(header: string) {
  const [, token, publicKey] = /^vapid t=([^,]+), k=(.+)$/.exec(header)!;
  const [head, claims, signature] = token!.split('.');
  const key = await crypto.subtle.importKey('raw', fromBase64url(publicKey!), P256, false, [
    'verify',
  ]);
  const valid = await crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    fromBase64url(signature!),
    encoder.encode(`${head}.${claims}`),
  );
  const json = (part: string) => JSON.parse(new TextDecoder().decode(fromBase64url(part)));
  return { valid, publicKey, head: json(head!), claims: json(claims!) };
}

describe('encryptMessage', () => {
  it('gives the bytes of the example of RFC 8291', async () => {
    const body = await encryptMessage('When I grow up, I want to be a watermelon', receiver, {
      publicKey:
        'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
      privateKey: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
      salt: 'DGv6ra1nlYgDCS1FRnbzlw',
    });

    expect(base64url(body)).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    );
  });

  it('takes a new salt and a new sender key for each message', async () => {
    const first = await encryptMessage('hello', receiver);
    const second = await encryptMessage('hello', receiver);

    expect(first.slice(0, 16)).not.toEqual(second.slice(0, 16));
    expect(first.slice(21, 86)).not.toEqual(second.slice(21, 86));
  });

  it('takes a text that just fills one record and refuses a longer one', async () => {
    const body = await encryptMessage('a'.repeat(MAX_TEXT_BYTES), receiver);

    expect(body).toHaveLength(4096);
    await expect(encryptMessage('é'.repeat(MAX_TEXT_BYTES / 2 + 1), receiver)).rejects.toThrow(
      'longer than 3993 bytes',
    );
  });
});

describe('vapidAuthorization', () => {
  it('signs a token that the public key verifies and that lives at most a day', async () => {
    const keys = await newKeys();
    const now = Date.UTC(2026, 0, 1);

    const token = await read(
      await vapidAuthorization('https://push.example.net/send/abc?d=1', keys, now),
    );

    expect(token.valid).toBe(true);
    expect(token.publicKey).toBe(keys.publicKey);
    expect(token.head).toEqual({ typ: 'JWT', alg: 'ES256' });
    expect(token.claims).toMatchObject({ aud: 'https://push.example.net', sub: keys.contact });
    expect(token.claims.exp - now / 1000).toBeGreaterThan(0);
    expect(token.claims.exp - now / 1000).toBeLessThanOrEqual(24 * 60 * 60);
  });

  it('refuses a public key that is not an uncompressed point', async () => {
    const keys = { ...(await newKeys()), publicKey: 'BAAA' };

    await expect(vapidAuthorization('https://push.example.net/a', keys, 0)).rejects.toThrow(
      'not an uncompressed P-256 point',
    );
  });
});
