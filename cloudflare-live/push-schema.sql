-- Private browser push subscriptions, encrypted at rest. Never returned as a feed.
CREATE TABLE IF NOT EXISTS push_devices (
 id TEXT PRIMARY KEY, endpoint_id TEXT NOT NULL UNIQUE, subscription TEXT NOT NULL,
 station TEXT NOT NULL, grade TEXT NOT NULL CHECK(grade IN ('E10','U91')),
 horizon INTEGER NOT NULL CHECK(horizon BETWEEN 1 AND 5), threshold INTEGER NOT NULL CHECK(threshold IN (20,35,50)),
 created_at INTEGER NOT NULL, checked_at INTEGER NOT NULL DEFAULT 0,
 risk INTEGER, latched INTEGER NOT NULL DEFAULT 0, last_alert INTEGER NOT NULL DEFAULT 0,
 last_accepted INTEGER NOT NULL DEFAULT 0, last_test INTEGER NOT NULL DEFAULT 0,
 test_day INTEGER NOT NULL DEFAULT 0, test_count INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS push_scan ON push_devices(checked_at);
CREATE TABLE IF NOT EXISTS push_test_budget(day INTEGER PRIMARY KEY, count INTEGER NOT NULL);
