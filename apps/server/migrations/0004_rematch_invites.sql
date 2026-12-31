CREATE TABLE rematch_invites (
  game_id TEXT PRIMARY KEY,
  asker_id TEXT NOT NULL REFERENCES players(id),
  asked_id TEXT NOT NULL REFERENCES players(id),
  pace TEXT NOT NULL,
  asked_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX rematch_invites_asked ON rematch_invites(asked_id);
CREATE INDEX rematch_invites_asker ON rematch_invites(asker_id);
