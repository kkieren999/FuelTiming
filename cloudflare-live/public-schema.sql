CREATE TABLE IF NOT EXISTS live_display (
  grade TEXT PRIMARY KEY,
  checked_at INTEGER NOT NULL,
  catalogue_at INTEGER NOT NULL,
  items TEXT NOT NULL,
  close_json TEXT NOT NULL,
  median REAL,
  price_count INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS live_daily (
  day INTEGER NOT NULL,
  grade TEXT NOT NULL,
  market REAL,
  stations_json TEXT NOT NULL,
  PRIMARY KEY (day, grade)
);

CREATE INDEX IF NOT EXISTS live_daily_grade_day ON live_daily(grade, day);

