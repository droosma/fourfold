import { expect } from '@playwright/test';
import type { ConsoleMessage, Locator, Page } from '@playwright/test';

export function errorsOf(
  page: Page,
  expected: (message: ConsoleMessage) => boolean = () => false,
): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && !expected(message)) errors.push(message.text());
  });
  return errors;
}

export const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
export const handCards = (page: Page) => region(page, 'Your hand').getByRole('button');
export const panelOf = (page: Page) => page.getByRole('region', { name: /^Play / });
export const drawPile = (page: Page) =>
  page.getByRole('button', { name: /^Draw, \d+ cards? left in the pile$/ });
export const myTurn = (page: Page) =>
  page.getByText(/^(Draw 2 cards or play 1|Hand is full: play a card)/);
export const secondDraw = (page: Page) => page.getByText(/^Draw 1 more card/);

async function pay(page: Page, line: Locator, chosen: number) {
  const hand = handCards(page);
  for (let other = 0; other < (await hand.count()); other += 1) {
    if (!(await line.textContent())?.startsWith('Pay:')) return;
    if (other !== chosen) await hand.nth(other).click();
  }
}

async function playHalf(page: Page, chosen: number): Promise<boolean> {
  const panel = panelOf(page);
  const line = panel.getByRole('paragraph');
  if ((await line.textContent())?.startsWith('Tap a tree')) {
    await region(page, 'Forest').getByRole('button', { disabled: false }).first().click();
  }
  await pay(page, line, chosen);
  const play = panel.getByRole('button', { name: 'Play', exact: true });
  if (!(await play.isEnabled())) return false;
  await play.click();
  return true;
}

async function playCard(page: Page, chosen: number): Promise<boolean> {
  await handCards(page).nth(chosen).click();
  const panel = panelOf(page);
  const halves = panel.getByRole('button').filter({ hasNotText: /^(✕|Face down|Play)$/ });
  for (let half = 0; half < (await halves.count()); half += 1) {
    await halves.nth(half).click();
    if (await playHalf(page, chosen)) return true;
  }
  await panel.getByRole('button', { name: 'Cancel' }).click();
  return false;
}

async function playFaceDown(page: Page) {
  await handCards(page).first().click();
  const panel = panelOf(page);
  await panel.getByRole('button', { name: 'Face down' }).click();
  await panel.getByRole('button', { name: 'Play', exact: true }).click();
}

async function drawCard(page: Page) {
  if (await drawPile(page).isEnabled()) return drawPile(page).click();
  if (!(await secondDraw(page).isVisible())) return playFaceDown(page);
  await region(page, 'Forest floor').getByRole('button').first().click();
  await page.getByRole('button', { name: 'Take this card' }).click();
}

export async function takeAction(page: Page) {
  if (await myTurn(page).isVisible()) {
    const count = await handCards(page).count();
    for (let card = 0; card < count; card += 1) {
      if (await playCard(page, card)) return;
    }
  }
  await drawCard(page);
}

export async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(() =>
    [document.documentElement, document.querySelector('main')!].map(
      (element) => element.scrollWidth - element.clientWidth,
    ),
  );
  expect(overflow, `sideways scroll at ${page.viewportSize()!.width} px`).toEqual([0, 0]);
}

export async function scoresOf(page: Page): Promise<(string | null)[]> {
  const tabs = page.getByRole('navigation', { name: 'Forests' });
  const players = tabs.getByRole('button', { name: /points?$/ });
  return Promise.all((await players.all()).map((tab) => tab.getAttribute('aria-label')));
}
