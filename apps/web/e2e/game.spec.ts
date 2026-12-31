import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { BUILT_URL } from '../playwright.config';

const SEED = 'e2e';
const BOT_STEP = 1000;
const GAMES = [
  { level: 'Easy', viewport: { width: 320, height: 568 } },
  { level: 'Normal', viewport: { width: 360, height: 640 } },
  { level: 'Hard', viewport: { width: 360, height: 640 } },
];

test.describe.configure({ mode: 'parallel' });

function errorsOf(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const handCards = (page: Page) => region(page, 'Your hand').getByRole('button');
const panelOf = (page: Page) => page.getByRole('region', { name: /^Play / });
const result = (page: Page) =>
  page.getByRole('dialog', { name: /^(You win|The bot wins|A draw)$/ });
const drawPile = (page: Page) =>
  page.getByRole('button', { name: /^Draw, \d+ cards? left in the pile$/ });
const myTurn = (page: Page) =>
  page.getByText(/^(Draw 2 cards or play 1|Hand is full: play a card)/);
const secondDraw = (page: Page) => page.getByText(/^Draw 1 more card/);

async function waitForTurn(page: Page) {
  await expect(async () => {
    const ready = myTurn(page).or(secondDraw(page)).or(result(page));
    if (!(await ready.isVisible())) await page.clock.runFor(BOT_STEP);
    await expect(ready).toBeVisible({ timeout: 100 });
  }).toPass({ intervals: [0], timeout: 20_000 });
}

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

async function takeAction(page: Page) {
  if (await myTurn(page).isVisible()) {
    const count = await handCards(page).count();
    for (let card = 0; card < count; card += 1) {
      if (await playCard(page, card)) return;
    }
  }
  await drawCard(page);
}

async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(() =>
    [document.documentElement, document.querySelector('main')!].map(
      (element) => element.scrollWidth - element.clientWidth,
    ),
  );
  expect(overflow, `sideways scroll at ${page.viewportSize()!.width} px`).toEqual([0, 0]);
}

async function scoresOf(page: Page): Promise<(string | null)[]> {
  const tabs = page.getByRole('navigation', { name: 'Forests' });
  const players = tabs.getByRole('button', { name: /points?$/ });
  return Promise.all((await players.all()).map((tab) => tab.getAttribute('aria-label')));
}

async function capture(page: Page, testInfo: TestInfo, name: string) {
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`) });
}

async function expectAccessible(page: Page, screen: string) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  const serious = violations
    .filter(({ impact }) => impact === 'serious' || impact === 'critical')
    .map(({ id, nodes }) => ({ id, targets: nodes.map((node) => node.target.join(' ')) }));
  expect(serious, `serious findings on ${screen}`).toEqual([]);
}

async function startGame(page: Page) {
  await page.getByRole('button', { name: 'Start a game' }).click();
  await expect(page.getByRole('heading', { name: 'Game' })).toBeAttached();
}

async function playGame(page: Page, testInfo: TestInfo) {
  await startGame(page);

  let reloaded = false;
  for (let action = 0; ; action += 1) {
    await waitForTurn(page);
    if (await result(page).isVisible()) break;
    await expectNoSidewaysScroll(page);
    const scores = await scoresOf(page);
    if (!reloaded && action >= 10 && !scores[0]!.endsWith(' 0 points')) {
      await capture(page, testInfo, 'table');
      await page.reload();
      await waitForTurn(page);
      expect(await scoresOf(page)).toEqual(scores);
      reloaded = true;
    }
    await takeAction(page);
  }

  expect(reloaded, 'the game was reloaded in the middle').toBe(true);
  await expectNoSidewaysScroll(page);
  await capture(page, testInfo, 'result');
}

for (const { level, viewport } of GAMES) {
  test.describe(`at ${viewport.width} x ${viewport.height} px`, () => {
    test.use({ viewport });

    test(`plays a full game on ${level}`, async ({ page }, testInfo) => {
      const errors = errorsOf(page);
      await page.clock.install();
      await page.goto(`/?seed=${SEED}`);
      await page.getByRole('button', { name: level }).click();
      await playGame(page, testInfo);
      expect(errors).toEqual([]);
    });
  });
}

test('the built site plays a full game under its own policy', async ({ page }, testInfo) => {
  const errors = errorsOf(page);
  await page.clock.install();
  const response = await page.goto(BUILT_URL);
  expect(response!.headers()['content-security-policy']).toContain("default-src 'self'");
  await playGame(page, testInfo);
  await page.goto(`${BUILT_URL}/#/rules`);
  await page.waitForLoadState('networkidle');
  await page.goto(`${BUILT_URL}/404.html`);
  await expect(page.getByRole('link', { name: 'Open Fourfold' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('has no serious accessibility findings', async ({ page }, testInfo) => {
  const errors = errorsOf(page);
  await page.clock.install();
  await page.goto(`/?seed=${SEED}`);
  await expectAccessible(page, 'the home screen');
  await startGame(page);
  await waitForTurn(page);

  const trees = region(page, 'Forest').getByRole('button');
  for (let action = 0; (await trees.count()) === 0; action += 1) {
    expect(action, 'actions before the first tree').toBeLessThan(10);
    await takeAction(page);
    await waitForTurn(page);
  }
  await expectAccessible(page, 'the table');

  await handCards(page).first().click();
  await expect(panelOf(page)).toBeVisible();
  await expectAccessible(page, 'the panel');
  await capture(page, testInfo, 'panel');
  await panelOf(page).getByRole('button', { name: 'Cancel' }).click();

  await trees.first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expectAccessible(page, 'the tree sheet');
  expect(errors).toEqual([]);
});
