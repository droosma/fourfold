import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

const web = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (path: string): string => readFileSync(join(web, path), 'utf8');

const Manifest = z.object({
  name: z.string(),
  id: z.string(),
  start_url: z.string(),
  scope: z.string(),
  display: z.string(),
  background_color: z.string(),
  theme_color: z.string(),
  icons: z.array(z.object({ src: z.string(), sizes: z.string(), purpose: z.string().optional() })),
});
const manifest = Manifest.parse(JSON.parse(read('public/manifest.webmanifest')));

const deep = /--deep: (#[0-9a-f]{6});/.exec(read('src/styles/tokens.css'))?.[1];
const index = new DOMParser().parseFromString(read('index.html'), 'text/html');
const attribute = (selector: string, name: string) =>
  index.querySelector(selector)?.getAttribute(name);

function pngSize(src: string): string {
  const bytes = readFileSync(join(web, 'public', src));
  return `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`;
}

describe('the web app manifest', () => {
  it('opens the whole site on its own, in the color of the page', () => {
    expect(manifest).toMatchObject({
      name: 'Fourfold',
      id: '/',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      background_color: deep,
      theme_color: deep,
    });
    expect(attribute('link[rel="manifest"]', 'href')).toBe('/manifest.webmanifest');
    expect(attribute('meta[name="theme-color"]', 'content')).toBe(deep);
  });

  it('has icons of the sizes it says, one of them maskable', () => {
    for (const icon of manifest.icons) {
      expect(pngSize(icon.src), icon.src).toBe(icon.sizes);
    }
    expect(manifest.icons.map((icon) => `${icon.sizes} ${icon.purpose ?? 'any'}`)).toEqual([
      '192x192 any',
      '512x512 any',
      '512x512 maskable',
    ]);
  });

  it('has the icon for an iPhone', () => {
    expect(attribute('link[rel="apple-touch-icon"]', 'href')).toBe('/icons/apple-touch-icon.png');
    expect(pngSize('/icons/apple-touch-icon.png')).toBe('180x180');
  });
});
