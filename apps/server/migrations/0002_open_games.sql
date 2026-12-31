CREATE TABLE open_games (
  game_id TEXT NOT NULL,
  player_id TEXT NOT NULL REFERENCES players(id),
  pace TEXT NOT NULL DEFAULT 'live',
  opened_at INTEGER NOT NULL,
  moved_at INTEGER,
  turn INTEGER,
  ends_at INTEGER,
  PRIMARY KEY (game_id, player_id)
);
CREATE INDEX open_games_player ON open_games(player_id);
