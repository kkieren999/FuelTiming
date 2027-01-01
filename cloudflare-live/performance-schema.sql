-- Private daily-close audit; public route serves aggregates only.
CREATE TABLE IF NOT EXISTS performance_origins (
 grade TEXT NOT NULL, day INTEGER NOT NULL, case_count INTEGER NOT NULL,
 predictions_json TEXT NOT NULL, PRIMARY KEY(grade,day)
);
CREATE TABLE IF NOT EXISTS performance_scores (
 grade TEXT NOT NULL, day INTEGER NOT NULL, summary_json TEXT NOT NULL,
 PRIMARY KEY(grade,day)
);
CREATE INDEX IF NOT EXISTS performance_scores_day ON performance_scores(day,grade);
