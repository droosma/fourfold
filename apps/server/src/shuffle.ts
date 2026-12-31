const toHex = (bytes: Uint8Array) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

export const createSeed = () => toHex(crypto.getRandomValues(new Uint8Array(16)));

export async function hashSeed(seed: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(seed));
  return toHex(new Uint8Array(digest));
}
