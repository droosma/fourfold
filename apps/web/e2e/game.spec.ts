import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page, TestInfo } from '@playwright/test';
import { BUILT_URL } from '../playwright.config';
import {
  errorsOf,
  expectNoSidewaysScroll,
  handCards,
  myTurn,
  panelOf,
  region,
  scoresOf,
  secondDraw,
  takeAction,
} from './table';

const SEED = 'e2e';
const BOT_STEP = 1000;
const GAMES = [
  { level: 'Easy', viewport: { width: 320, height: 568 } },
  { level: 'Normal', viewport: { width: 360, height: 640 } },
  { level: 'Hard', viewport: { width: 360, height: 640 } },
];

test.describe.configure({ mode: 'parallel' });

// The game against the bot must not need the server.
test.beforeEach(({ page }) => page.route('**/api/**', (route) => route.abort()));

const result = (page: Page) =>
  page.getByRole('dialog', { name: /^(You win|The bot wins|A draw)$/ });

async function waitForTurn(page: Page) {
  await expect(async () => {
    const ready = myTurn(page).or(secondDraw(page)).or(result(page));
    if (!(await ready.isVisible())) await page.clock.runFor(BOT_STEP);
    await expect(ready).toBeVisible({ timeout: 100 });
  }).toPass({ intervals: [0], timeout: 20_000 });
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
  await page.getByRole('button', { name: 'Play against the bot' }).click();
  await expect(page.getByRole('heading', { name: 'Game' })).toBeAttached();
}

async function seedOf(page: Page): Promise<string> {
  return page.evaluate(() => JSON.parse(localStorage.getItem('fourfold.game')!).state.seed);
}

async function tableOf(page: Page) {
  return {
    scores: await scoresOf(page),
    hand: await handCards(page).evaluateAll((cards) =>
      cards.map((card) => card.getAttribute('aria-label')?.replace(/, new$/, '')),
    ),
  };
}

async function playGame(page: Page, testInfo: TestInfo) {
  await startGame(page);
  console.log(`${testInfo.title}: seed ${await seedOf(page)}`);

  let reloaded = false;
  for (let action = 0; ; action += 1) {
    await waitForTurn(page);
    if (await result(page).isVisible()) break;
    await expectNoSidewaysScroll(page);
    if (!reloaded && action >= 10) {
      const table = await tableOf(page);
      await capture(page, testInfo, 'table');
      await page.reload();
      await waitForTurn(page);
      expect(await tableOf(page)).toEqual(table);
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
  await expect(page.getByRole('heading', { name: 'How to play', level: 1 })).toBeVisible();
  await page.goto(`${BUILT_URL}/404.html`);
  await expect(page.getByRole('link', { name: 'Open Fourfold' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('the built site leads to the privacy page from sign-in and profile', async ({ page }) => {
  const errors = errorsOf(page);
  const heading = page.getByRole('heading', { name: 'Privacy', level: 1 });
  let signedIn = false;
  await page.route('**/api/me', (route) =>
    signedIn
      ? route.fulfill({
          json: { id: 'p1', name: 'Robin', nameChosen: true, createdAt: 0, showOnline: true },
        })
      : route.fulfill({ status: 401 }),
  );
  await page.route('**/api/auth/config', (route) =>
    route.fulfill({ json: { dev: false, google: true } }),
  );
  await page.route('**/api/me/stats', (route) =>
    route.fulfill({
      json: {
        games: 0,
        won: 0,
        lost: 0,
        drawn: 0,
        winRate: null,
        averageScore: null,
        bestScore: null,
        streak: null,
        strikes: 0,
      },
    }),
  );

  await page.route('**/api/me/blocks', (route) => route.fulfill({ json: { blocks: [] } }));
  await page.route('**/api/push', (route) => route.fulfill({ json: { publicKey: null } }));
  let signs = 0;
  await page.route('**/api/me/games', (route) => {
    signs += 1;
    return route.fulfill({ json: {} });
  });

  await page.goto('/privacy');
  await expect(heading).toBeVisible();
  await page.goto(`${BUILT_URL}/privacy`);
  await expect(heading).toBeVisible();
  await expectNoSidewaysScroll(page);

  await page.goto(`${BUILT_URL}/#/signin`);
  await page.getByRole('link', { name: 'Privacy' }).click();
  await expect(heading).toBeVisible();

  signedIn = true;
  await page.goto(`${BUILT_URL}/#/profile`);
  await expect(page.getByText('Robin')).toBeVisible();
  await expect(page.getByText('Finish a game against a person')).toBeVisible();
  await expect.poll(() => signs).toBeGreaterThan(0);
  await page.getByRole('link', { name: 'Privacy' }).click();
  await expect(heading).toBeVisible();

  expect(errors.filter((error) => !error.includes('401'))).toEqual([]);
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
