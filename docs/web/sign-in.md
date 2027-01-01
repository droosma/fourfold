# The web app: sign-in and player

The home screen and the game against the bot need no account and never call the
server. A player signs in only for something that needs an account.

## The address

`#/signin?returnTo=<hash route>` opens the sign-in screen. When the player is signed
in and has confirmed the name, the app replaces the address with `returnTo`. A
`returnTo` that does not start with `#/` leads to Home. The profile sends a
signed-out player to the sign-in.

| Player state | What the screen shows |
| --- | --- |
| `loading` | "Loading…" |
| `signed-out` | the [ways to sign in](#the-ways-to-sign-in) |
| `unreachable` | **Try again**, which loads the player again |
| `signed-in`, name not confirmed | the name sheet |
| `signed-in` | nothing: the app goes to `returnTo` |

**Home** is on the screen in each state. On the name sheet, **Cancel** and Escape
lead to Home.

## The ways to sign in

The screen reads `GET /api/auth/config`. It shows **Continue with Google** only when
`google` is true. Without Google and without [test players](#test-players) it says
"Signing in is not possible right now. You can play against the bot." When the
server does not answer, it offers **Try again**.

**Continue with Google** opens `/api/auth/google/start`. Its `returnTo` is the sign-in
address itself, so a new player confirms the name before the app goes on. A failed
sign-in comes back on `#/signin?error=1`, and the screen says so.

## The name

Other players see the display name of the account. After the first sign-in with Google
the name sheet shows with the suggested name. A name is 1 to 20 characters after
trimming.

## The profile

**Profile** on Home opens `#/profile`. A signed-out player gets the sign-in screen
and comes back after it.

Under the name, Profile shows the [statistics](../server.md#statistics) of the games
against people: games, won, lost, drawn, win rate, average score, best score and the
current streak. A player without a finished game gets one line instead. When the
numbers do not load, the screen says so.

- **Change name** opens the name sheet. When the name is not saved, the old name
  stays and the sheet says so.
- **Sign out** ends the sign-in on this device and leads Home.
- **Delete account** opens a sheet that names what goes. **Delete my account**
  deletes the account and leads Home. **Cancel** and Escape close the sheet.
  While the player has an open game, the account stays, and the sheet says to
  finish, resign or cancel the games first.

## Test players

In a development build, when `GET /api/auth/config` says `dev: true`, as under
`npm run dev`, the screen also offers **Play as Ana** and **Play as Ben**. The choice
is for this tab only: each API call then has `dev=<name>`. Open the app at
`localhost`, because the server refuses changes from another origin.

## The parts

| Path in `apps/web/src` | Content |
| --- | --- |
| `data/api.ts` | `apiFetch`: `fetch` with a limit of 10 s to read and 15 s to change |
| `data/player.ts` | `usePlayer()`: the state of the player, `rename`, `signOut`, `deleteAccount` and `reload` |
| `data/playerStats.ts` | `usePlayerStats()`: the statistics of the player, or `failed` |
| `data/signInRoute.ts` | the sign-in address |

The browser keeps the test player in `sessionStorage` under `fourfold.dev`. The sign-in
itself is a cookie that the server sets.
