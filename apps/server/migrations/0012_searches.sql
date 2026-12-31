CREATE TABLE searches (
  player_id TEXT PRIMARY KEY REFERENCES players(id),
  asked_at INTEGER NOT NULL,
  struck INTEGER NOT NULL,
  game_id TEXT
);
CREATE INDEX searches_waiting ON searches(asked_at);
ALTER TABLE players ADD COLUMN last_stranger_id TEXT;
