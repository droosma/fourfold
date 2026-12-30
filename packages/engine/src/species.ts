export type TreeKind = 'pine' | 'alder' | 'rowan' | 'hornbeam' | 'aspen' | 'yew';
export type Color = TreeKind;
export type Side = 'above' | 'below' | 'left' | 'right';
export type Group = 'bird' | 'plant' | 'cold-blooded' | 'fungus' | 'insect' | 'large' | 'hunter';
export type GuestKind =
  | 'nuthatch'
  | 'siskin'
  | 'raven'
  | 'stork'
  | 'mistletoe'
  | 'newt'
  | 'slowworm'
  | 'anemone'
  | 'morel'
  | 'beetle'
  | 'elk'
  | 'bison'
  | 'wildcat'
  | 'weasel'
  | 'ivy'
  | 'hawkmoth';
export type MatchBonus = { type: 'cards'; count: number } | { type: 'turn' };
export type TreeSpecies = { price: number; draw: number; bonus: MatchBonus | null };
export type GuestSpecies = TreeSpecies & { group: Group; sides: readonly Side[]; lasting: boolean };

export const LASTING_PRICE = 2;

const cards = (count: number): MatchBonus => ({ type: 'cards', count });
const turn: MatchBonus = { type: 'turn' };
const above: readonly Side[] = ['above'];
const below: readonly Side[] = ['below'];
const beside: readonly Side[] = ['left', 'right'];

const guest = (
  group: Group,
  sides: readonly Side[],
  price: number,
  extra: Partial<Pick<GuestSpecies, 'draw' | 'bonus' | 'lasting'>> = {},
): GuestSpecies => ({ group, sides, price, draw: 0, bonus: null, lasting: false, ...extra });

export const TREES: Readonly<Record<TreeKind, TreeSpecies>> = {
  pine: { price: 1, draw: 0, bonus: null },
  alder: { price: 1, draw: 1, bonus: null },
  rowan: { price: 2, draw: 0, bonus: cards(2) },
  hornbeam: { price: 3, draw: 0, bonus: null },
  aspen: { price: 0, draw: 0, bonus: null },
  yew: { price: 2, draw: 0, bonus: turn },
};

export const GUESTS: Readonly<Record<GuestKind, GuestSpecies>> = {
  nuthatch: guest('bird', above, 1),
  siskin: guest('bird', above, 0),
  raven: guest('bird', above, 2, { bonus: turn }),
  stork: guest('bird', above, 2, { bonus: cards(1) }),
  mistletoe: guest('plant', above, 0),
  newt: guest('cold-blooded', below, 1, { draw: 1 }),
  slowworm: guest('cold-blooded', below, 1),
  anemone: guest('plant', below, 0),
  morel: guest('fungus', below, 2, { lasting: true }),
  beetle: guest('insect', below, 1),
  elk: guest('large', beside, 3),
  bison: guest('large', beside, 2, { bonus: cards(2) }),
  wildcat: guest('hunter', beside, 2, { bonus: cards(1) }),
  weasel: guest('hunter', beside, 1, { draw: 1, bonus: turn }),
  ivy: guest('plant', beside, 0),
  hawkmoth: guest('insect', beside, 1),
};
