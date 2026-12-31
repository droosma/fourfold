import { MAX_NAME_LENGTH, PlayerName } from '@fourfold/protocol';

import { NO_OPEN_GAME, openGameCutoffs } from './openGames.js';

export type Player = {
  id: string;
  name: string;
  nameChosen: boolean;
  createdAt: number;
  showOnline: boolean;
};
export type Identity = { provider: 'google' | 'dev'; subject: string };

type PlayerRow = {
  id: string;
  name: string;
  name_chosen: number;
  created_at: number;
  show_online: number;
};

const COLUMNS = 'id, name, name_chosen, created_at, show_online';

const toPlayer = (row: PlayerRow): Player => ({
  id: row.id,
  name: row.name,
  nameChosen: row.name_chosen === 1,
  createdAt: row.created_at,
  showOnline: row.show_online === 1,
});

function toName(suggested: string): string {
  let cut = '';
  for (const char of suggested.trim()) {
    if (cut.length + char.length > MAX_NAME_LENGTH) break;
    cut += char;
  }
  return cut.trim() || 'Player';
}

async function playerWith(db: D1Database, identity: Identity): Promise<Player | null> {
  const row = await db
    .prepare(
      `SELECT ${COLUMNS} FROM players
       JOIN identities ON identities.player_id = players.id
       WHERE provider = ? AND subject = ?`,
    )
    .bind(identity.provider, identity.subject)
    .first<PlayerRow>();
  return row && toPlayer(row);
}

export async function findOrCreatePlayer(
  db: D1Database,
  identity: Identity,
  suggestedName: string,
): Promise<Player> {
  const found = await playerWith(db, identity);
  if (found) return found;

  const player: Player = {
    id: crypto.randomUUID(),
    name: toName(suggestedName),
    nameChosen: false,
    createdAt: Date.now(),
    showOnline: true,
  };
  try {
    await db.batch([
      db
        .prepare('INSERT INTO players (id, name, created_at) VALUES (?, ?, ?)')
        .bind(player.id, player.name, player.createdAt),
      db
        .prepare('INSERT INTO identities (provider, subject, player_id) VALUES (?, ?, ?)')
        .bind(identity.provider, identity.subject, player.id),
    ]);
  } catch (error) {
    const winner = await playerWith(db, identity);
    if (winner) return winner;
    throw error;
  }
  return player;
}

export async function getPlayer(db: D1Database, id: string): Promise<Player | null> {
  const row = await db
    .prepare(`SELECT ${COLUMNS} FROM players WHERE id = ?`)
    .bind(id)
    .first<PlayerRow>();
  return row && toPlayer(row);
}

export async function renamePlayer(
  db: D1Database,
  id: string,
  name: string,
): Promise<Player | null> {
  const row = await db
    .prepare(`UPDATE players SET name = ?, name_chosen = 1 WHERE id = ? RETURNING ${COLUMNS}`)
    .bind(PlayerName.parse(name), id)
    .first<PlayerRow>();
  return row && toPlayer(row);
}

export async function deletePlayer(db: D1Database, id: string, now: number): Promise<boolean> {
  const results = await db.batch(
    [
      'DELETE FROM open_games WHERE player_id = ?1',
      'UPDATE game_players SET player_id = NULL WHERE player_id = ?1',
      'DELETE FROM push_subscriptions WHERE player_id = ?1',
      'DELETE FROM sessions WHERE player_id = ?1',
      'DELETE FROM rematch_invites WHERE (asker_id = ?1 OR asked_id = ?1)',
      'DELETE FROM game_invites WHERE (asker_id = ?1 OR asked_id = ?1)',
      'DELETE FROM searches WHERE player_id = ?1',
      'UPDATE players SET last_stranger_id = NULL WHERE last_stranger_id = ?1',
      'DELETE FROM blocks WHERE (blocker_id = ?1 OR blocked_id = ?1)',
      'DELETE FROM friendships WHERE (asker_id = ?1 OR asked_id = ?1)',
      'DELETE FROM friend_links WHERE player_id = ?1',
      'DELETE FROM friend_link_misses WHERE player_id = ?1',
      'DELETE FROM identities WHERE player_id = ?1',
      'DELETE FROM players WHERE id = ?1',
    ].map((statement) =>
      db.prepare(`${statement} AND ${NO_OPEN_GAME}`).bind(id, ...openGameCutoffs(now)),
    ),
  );
  return results.at(-1)!.meta.changes > 0 || (await getPlayer(db, id)) === null;
}
