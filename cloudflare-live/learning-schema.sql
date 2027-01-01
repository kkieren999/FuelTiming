-- Private trainer: no public raw-history endpoint.
CREATE TABLE IF NOT EXISTS training_daily (
 day INTEGER NOT NULL, grade TEXT NOT NULL, prices_json TEXT NOT NULL,
 PRIMARY KEY(grade,day)
);
CREATE TABLE IF NOT EXISTS learning_state (
 grade TEXT PRIMARY KEY, day INTEGER NOT NULL, status_json TEXT NOT NULL, model_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS learning_validation (
 grade TEXT NOT NULL, day INTEGER NOT NULL, predictions_json TEXT NOT NULL,
 PRIMARY KEY(grade,day)
);
