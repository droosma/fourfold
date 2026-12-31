import { webcrypto } from 'node:crypto';
import { Buffer } from 'node:buffer';
import process from 'node:process';

const pair = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
  'sign',
  'verify',
]);
const point = await webcrypto.subtle.exportKey('raw', pair.publicKey);
const { d } = await webcrypto.subtle.exportKey('jwk', pair.privateKey);

process.stdout.write(
  `VAPID_PUBLIC_KEY=${Buffer.from(point).toString('base64url')}\nVAPID_PRIVATE_KEY=${d}\n`,
);
