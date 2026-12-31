CREATE TABLE game_invites (
  game_id TEXT PRIMARY KEY,
  asker_id TEXT NOT NULL REFERENCES players(id),
  asked_id TEXT NOT NULL REFERENCES players(id),
  pace TEXT NOT NULL,
  asked_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX game_invites_pair ON game_invites(min(asker_id, asked_id), max(asker_id, asked_id));
CREATE INDEX game_invites_asked ON game_invites(asked_id);
CREATE INDEX game_invites_asker ON game_invites(asker_id);
