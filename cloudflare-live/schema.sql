CREATE TABLE IF NOT EXISTS sync_status (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  state TEXT NOT NULL DEFAULT 'waiting',
  last_attempt INTEGER NOT NULL DEFAULT 0,
  lease_until INTEGER NOT NULL DEFAULT 0,
  last_success INTEGER NOT NULL DEFAULT 0,
  catalogue_at INTEGER NOT NULL DEFAULT 0,
  catalogue_attempt INTEGER NOT NULL DEFAULT 0,
  catalogue_error_code TEXT,
  catalogue_failure_at INTEGER NOT NULL DEFAULT 0,
  catalogue_retry_at INTEGER NOT NULL DEFAULT 0,
  station_count INTEGER NOT NULL DEFAULT 0,
  grade_count INTEGER NOT NULL DEFAULT 0,
  price_count INTEGER NOT NULL DEFAULT 0,
  reporting_sites INTEGER NOT NULL DEFAULT 0,
  stockouts INTEGER NOT NULL DEFAULT 0,
  invalid_count INTEGER NOT NULL DEFAULT 0,
  newest_report_at INTEGER NOT NULL DEFAULT 0,
  error_code TEXT
);

INSERT OR IGNORE INTO sync_status (id) VALUES (1);

CREATE TABLE IF NOT EXISTS snapshots (
  kind TEXT PRIMARY KEY,
  checked_at INTEGER NOT NULL,
  item_count INTEGER NOT NULL,
  chunk_count INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS snapshot_chunks (
  kind TEXT NOT NULL,
  part INTEGER NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY (kind, part)
);
