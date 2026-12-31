CREATE TABLE blocks (
  id TEXT NOT NULL UNIQUE DEFAULT (lower(hex(randomblob(16)))),
  blocker_id TEXT NOT NULL REFERENCES players(id),
  blocked_id TEXT NOT NULL REFERENCES players(id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (blocker_id, blocked_id)
);
CREATE INDEX blocks_blocked ON blocks(blocked_id);
