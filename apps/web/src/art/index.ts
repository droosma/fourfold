import type { GuestKind, TreeKind } from '@fourfold/engine';
import nuthatch from './g-nuthatch.webp';
import siskin from './g-siskin.webp';
import raven from './g-raven.webp';
import stork from './g-stork.webp';
import mistletoe from './g-mistletoe.webp';
import newt from './g-newt.webp';
import slowworm from './g-slowworm.webp';
import anemone from './g-anemone.webp';
import morel from './g-morel.webp';
import beetle from './g-beetle.webp';
import elk from './g-elk.webp';
import bison from './g-bison.webp';
import wildcat from './g-wildcat.webp';
import weasel from './g-weasel.webp';
import ivy from './g-ivy.webp';
import hawkmoth from './g-hawkmoth.webp';
import pineTree from './t-pine.webp';
import alderTree from './t-alder.webp';
import rowanTree from './t-rowan.webp';
import hornbeamTree from './t-hornbeam.webp';
import aspenTree from './t-aspen.webp';
import yewTree from './t-yew.webp';
import bareTree from './t-bare.webp';

export const treeArt: Record<TreeKind | 'bare', string> = {
  pine: pineTree,
  alder: alderTree,
  rowan: rowanTree,
  hornbeam: hornbeamTree,
  aspen: aspenTree,
  yew: yewTree,
  bare: bareTree,
};

export const guestArt: Record<GuestKind, string> = {
  nuthatch,
  siskin,
  raven,
  stork,
  mistletoe,
  newt,
  slowworm,
  anemone,
  morel,
  beetle,
  elk,
  bison,
  wildcat,
  weasel,
  ivy,
  hawkmoth,
};
