CREATE TABLE friend_links (
  code_hash TEXT PRIMARY KEY,
  player_id TEXT NOT NULL REFERENCES players(id),
  ends_at INTEGER NOT NULL,
  id TEXT NOT NULL UNIQUE DEFAULT (lower(hex(randomblob(16)))),
  name TEXT,
  made_at INTEGER NOT NULL,
  joins INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX friend_links_player ON friend_links(player_id);
CREATE TABLE friend_link_misses (
  player_id TEXT PRIMARY KEY REFERENCES players(id),
  misses INTEGER NOT NULL,
  since INTEGER NOT NULL
);
