CREATE TABLE games (
  id TEXT PRIMARY KEY,
  pace TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER NOT NULL,
  starter INTEGER NOT NULL,
  end_reason TEXT NOT NULL
);
CREATE TABLE game_players (
  game_id TEXT NOT NULL REFERENCES games(id),
  seat INTEGER NOT NULL,
  player_id TEXT REFERENCES players(id),
  ended_at INTEGER NOT NULL,
  outcome TEXT NOT NULL,
  summary TEXT NOT NULL,
  PRIMARY KEY (game_id, seat)
);
CREATE INDEX game_players_player ON game_players(player_id, ended_at);
