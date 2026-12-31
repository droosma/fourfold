import { toHex } from './hash.js';

export const createSeed = () => toHex(crypto.getRandomValues(new Uint8Array(16)));
