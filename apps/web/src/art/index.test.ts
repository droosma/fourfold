import { GUESTS, TREES } from '@fourfold/engine';
import type { GuestKind, TreeKind } from '@fourfold/engine';
import { describe, expect, it } from 'vitest';
import { guestArt, treeArt } from './index';

const treeKinds = [...(Object.keys(TREES) as TreeKind[]), 'bare' as const];
const guestKinds = Object.keys(GUESTS) as GuestKind[];

describe('art', () => {
  it.each(treeKinds)('has a picture for the tree %s', (kind) => {
    expect(treeArt[kind]).toContain(`t-${kind}.webp`);
  });

  it.each(guestKinds)('has a picture for the guest %s', (kind) => {
    expect(guestArt[kind]).toContain(`g-${kind}.webp`);
  });
});
