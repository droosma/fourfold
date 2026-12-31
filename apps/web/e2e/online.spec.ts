import { createDeck, HAND_LIMIT, newGame, viewFor } from '@fourfold/engine';
import type { GameState } from '@fourfold/engine';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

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
    route.fulfill({ json: { id: 'p1', name: 'Ana', nameChosen: true, createdAt: 1 } }),
  );
  await page.routeWebSocket('**/api/games/*', (socket) => {
    socket.onMessage((message) => {
      if (message === 'ping') return socket.send('pong');
      socket.send(JSON.stringify({ type: 'joined', seat: 0, gameId: 'g', opponentName: 'Ben' }));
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
