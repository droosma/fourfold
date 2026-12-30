export function newSeed(): string {
  const fixed = import.meta.env.DEV
    ? new URLSearchParams(window.location.search).get('seed')
    : null;
  return fixed || String(Date.now());
}
