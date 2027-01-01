import { createDeck, HAND_LIMIT, newGame, viewFor } from '@fourfold/engine';
import type { GameState } from '@fourfold/engine';
import { expect, test } from '@playwright/test';
import type { Browser, Page, WebSocketRoute } from '@playwright/test';
import {
  drawPile,
  errorsOf,
  expectNoSidewaysScroll,
  handCards,
  myTurn,
  scoresOf,
  secondDraw,
  takeAction,
} from './table';

const TREES = 8;
const deck = createDeck().cards;

function crowded(current: 0 | 1): GameState {
  const base = newGame('online', current);
  const forest = deck
    .filter((card) => card.type === 'tree')
    .slice(0, TREES)
    .map((card) => ({ cardId: card.id, kind: card.kind, guests: {} }));
  return {
    ...base,
    floor: deck.slice(60, 68),
    players: [
      { hand: deck.slice(30, 30 + HAND_LIMIT), forest, canSwap: false },
      { hand: deck.slice(50, 56), forest: [], canSwap: false },
    ],
  };
}

async function openTable(page: Page, current: 0 | 1, msLeft: number, opponentConnected: boolean) {
  await page.route('**/api/me', (route) =>
    route.fulfill({
      json: { id: 'p1', name: 'Ana', nameChosen: true, createdAt: 1, showOnline: true },
    }),
  );
  await page.routeWebSocket('**/api/games/*', (socket) => {
    socket.onMessage((message) => {
      if (message === 'ping') return socket.send('pong');
      socket.send(
        JSON.stringify({ type: 'joined', seat: 0, gameId: 'g', pace: 'live', opponentName: 'Ben' }),
      );
      socket.send(
        JSON.stringify({
          type: 'state',
          view: viewFor(crowded(current), 0),
          seats: [
            { name: 'Ana', connected: true },
            { name: 'Ben', connected: opponentConnected },
          ],
          deadline: 0,
          msLeft,
        }),
      );
    });
  });
  await page.goto('/#/game/g');
}

async function expectToFit(page: Page) {
  const overflow = await page.evaluate(() => {
    const main = document.querySelector('main')!;
    return [
      document.documentElement.scrollWidth - document.documentElement.clientWidth,
      main.scrollWidth - main.clientWidth,
      main.scrollHeight - main.clientHeight,
    ];
  });
  expect(overflow).toEqual([0, 0, 0]);
}

test.describe('with a faked server at 320 x 568 px', () => {
  test.use({ viewport: { width: 320, height: 568 } });

  test('the table fits with the timer and a banner', async ({ page }, testInfo) => {
    await openTable(page, 0, 45_000, false);
    await expect(page.getByRole('timer')).toBeVisible();
    await expect(page.getByText('Ben lost the connection.')).toBeVisible();
    await expectToFit(page);
    await page.screenshot({ path: testInfo.outputPath('banner.png') });
  });

  test('the table fits with the button to end the game and its question', async ({ page }) => {
    await openTable(page, 1, 0, false);
    await expect(page.getByText('Ben lost the connection.')).toBeVisible();
    await page.getByRole('button', { name: 'End the game' }).click();
    await expect(page.getByRole('button', { name: 'Keep waiting' })).toBeVisible();
    await expectToFit(page);
  });
});

/** The line to the game room of one page. A cut closes it and lets no new one
 *  through until it is mended. */
async function cuttableLine(page: Page) {
  let open: { app: WebSocketRoute; server: WebSocketRoute } | null = null;
  let cut = false;
  await page.routeWebSocket('**/api/games/*', (app) => {
    if (cut) return void app.close();
    open = { app, server: app.connectToServer() };
  });
  return {
    async cut() {
      cut = true;
      await Promise.all([open!.app.close(), open!.server.close()]);
    },
    mend() {
      cut = false;
    },
  };
}

/** A browser of its own, so that the two players share nothing. */
async function openBrowser(browser: Browser, { cuttable = true } = {}) {
  const context = await browser.newContext();
  const page = await context.newPage();
  // Until the sign-in, the server rightly answers 401 about the player.
  let signedOut = true;
  const errors = errorsOf(
    page,
    (message) =>
      signedOut && message.text().includes('401') && message.location().url.includes('/api/me'),
  );
  const line = cuttable ? await cuttableLine(page) : null;
  async function signIn(name: string) {
    const button = page.getByRole('button', { name: `Play as ${name}` });
    await expect(button).toBeVisible();
    signedOut = false;
    await button.click();
  }
  return { context, page, errors, line, signIn };
}

const result = (page: Page) => page.getByRole('dialog', { name: /^(You win|.+ wins|A draw)$/ });
const toMove = (page: Page) => myTurn(page).or(secondDraw(page));

/** Trees, cards and points of both players, the own ones first. */
async function countsOf(page: Page) {
  return (await scoresOf(page)).map((label) => label!.slice(label!.indexOf(',')));
}

async function expectSameScores(ana: Page, ben: Page) {
  await expect(async () => {
    expect((await countsOf(ben)).reverse()).toEqual(await countsOf(ana));
  }).toPass({ timeout: 10_000 });
}

/** What a move of this page changes, once the server has answered it. */
async function tableOf(page: Page) {
  const hand = await handCards(page).evaluateAll((cards) =>
    cards.map((card) => card.getAttribute('aria-label')),
  );
  const pile = await drawPile(page).getAttribute('aria-label');
  return JSON.stringify([await scoresOf(page), hand, pile]);
}

test('two players play a full game from the link to the result', async ({ browser }, testInfo) => {
  const first = await openBrowser(browser);
  const second = await openBrowser(browser);
  const ana = first.page;
  const ben = second.page;

  await ana.goto('/');
  await ana.getByRole('button', { name: 'Play with someone' }).click();
  await first.signIn('Ana');
  await ana.getByRole('button', { name: 'Get a link' }).click();
  const link = await ana.getByText(/#\/game\/.+\?invite=1$/).innerText();

  await ben.goto(link);
  await ben.getByRole('button', { name: 'Play', exact: true }).click();
  await second.signIn('Ben');
  for (const page of [ana, ben]) {
    await expect(page.getByRole('heading', { name: 'Game' })).toBeAttached();
  }

  let reloaded = false;
  let cut = false;
  for (let action = 0; ; action += 1) {
    await expect
      .poll(async () => (await toMove(ana).or(result(ana)).isVisible()) || toMove(ben).isVisible())
      .toBe(true);
    await expectSameScores(ana, ben);
    if (await result(ana).isVisible()) break;
    await expectNoSidewaysScroll(ana);
    await expectNoSidewaysScroll(ben);

    if (!reloaded && action >= 10) {
      const counts = await countsOf(ben);
      await ben.reload();
      await expect.poll(() => countsOf(ben)).toEqual(counts);
      reloaded = true;
    }
    if (!cut && action >= 20) {
      await first.line!.cut();
      await expect(ana.getByText('Connection lost. Reconnecting…')).toBeVisible();
      await expect(ben.getByText('Ana lost the connection.')).toBeVisible();
      first.line!.mend();
      await expect(ana.getByText('Connection lost. Reconnecting…')).toBeHidden();
      await expect(ben.getByText('Ana lost the connection.')).toBeHidden();
      cut = true;
    }

    const mover = (await toMove(ana).isVisible()) ? ana : ben;
    const before = await tableOf(mover);
    await takeAction(mover);
    await expect.poll(async () => (await tableOf(mover)) !== before).toBe(true);
  }

  expect(reloaded, 'a page was reloaded in the middle').toBe(true);
  expect(cut, 'the connection was cut once').toBe(true);
  await expect(result(ben)).toBeVisible();
  const titles = await Promise.all(
    [ana, ben].map((page) => result(page).getByRole('heading', { level: 2 }).innerText()),
  );
  expect([
    ['You win', 'Ana wins'],
    ['Ben wins', 'You win'],
    ['A draw', 'A draw'],
  ]).toContainEqual(titles);
  await ana.screenshot({ path: testInfo.outputPath('ana-result.png') });
  await ben.screenshot({ path: testInfo.outputPath('ben-result.png') });

  const finished = ana.url();
  await result(ana).getByRole('button', { name: 'Play again' }).click();
  await expect(result(ana).getByText('Waiting for Ben…')).toBeVisible();
  await result(ben).getByRole('button', { name: 'Play again' }).click();
  for (const page of [ana, ben]) {
    await expect(result(page)).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Game' })).toBeAttached();
  }
  expect(ana.url()).not.toBe(finished);
  expect(ben.url()).toBe(ana.url());
  expect([...first.errors, ...second.errors]).toEqual([]);
  await Promise.all([first.context.close(), second.context.close()]);
});

test('two browsers that search land in the same live game', async ({ browser }, testInfo) => {
  const players = [
    await openBrowser(browser, { cuttable: false }),
    await openBrowser(browser, { cuttable: false }),
  ];
  for (const [index, { page, signIn }] of players.entries()) {
    await page.goto('/');
    await page.getByRole('button', { name: 'Find an opponent' }).click();
    await signIn(['Ana', 'Ben'][index]!);
    await page.getByRole('button', { name: 'Find an opponent' }).click();
    await page.getByRole('button', { name: /^Live/ }).click();
    await page.screenshot({ path: testInfo.outputPath(`sheet-${index}.png`) });
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    if (index === 0) await expect(page.getByRole('timer')).toBeVisible();
  }
  const [ana, ben] = players.map(({ page }) => page) as [Page, Page];
  for (const page of [ana, ben]) {
    await expect(page).toHaveURL(/#\/game\/.+$/);
    await expect(page.getByRole('heading', { name: 'Game', exact: true })).toBeAttached();
  }
  expect(ben.url()).toBe(ana.url());
  await expect(ana.getByRole('button', { name: /^Ben,/ })).toBeVisible();
  await expect(ben.getByRole('button', { name: /^Ana,/ })).toBeVisible();
  expect(players.flatMap(({ errors }) => errors)).toEqual([]);
  await Promise.all(players.map(({ context }) => context.close()));
});
