-- One-time live D1 migration for the level+category list and the
-- contains-search rows_read fixes.
-- Run BEFORE deploying the matching API code (the new queries reference
-- word_categories.level / word_categories.english, the
-- level_category_count:* dataset_meta keys, and the FTS5 tables below).
-- Writes ~41,439 word_categories rows once, plus the one-time FTS build.

-- level + english denormalized from words so level+category lists can be
-- served in frequency order from idx_wc_cat_level_freq instead of
-- probing/sorting per page. english is part of the sort because the old
-- plan broke frequency_rank ties by english (idx_words_level_freq_order);
-- the response order must not change.
ALTER TABLE word_categories ADD COLUMN level TEXT;
ALTER TABLE word_categories ADD COLUMN english TEXT;
UPDATE word_categories
   SET level   = (SELECT level   FROM words WHERE words.id = word_categories.word_id),
       english = (SELECT english FROM words WHERE words.id = word_categories.word_id);
CREATE INDEX IF NOT EXISTS idx_wc_cat_level_freq
    ON word_categories (category_id, level, (frequency_rank IS NULL), frequency_rank, english, word_id);

-- Precomputed level+category totals (incl. explicit zeros for empty
-- combinations) so /v1/words?level&category never COUNTs the join.
INSERT OR IGNORE INTO dataset_meta (key, value)
SELECT 'level_category_count:' || l.level || ':' || c.slug, '0'
  FROM (SELECT DISTINCT level FROM words WHERE level IS NOT NULL) l
  CROSS JOIN categories c;
INSERT OR REPLACE INTO dataset_meta (key, value)
SELECT 'level_category_count:' || w.level || ':' || c.slug, CAST(COUNT(*) AS TEXT)
  FROM words w
  JOIN word_categories wc ON wc.word_id = w.id
  JOIN categories c ON c.id = wc.category_id
 WHERE w.level IS NOT NULL
 GROUP BY w.level, c.slug;

-- FTS5 trigram indexes for mode=contains search. External-content tables
-- over words.english / sense_translations.meaning. The API narrows to
-- FTS candidate rows and still applies the original LIKE as an exact
-- filter, so results are identical to the old full scan.
CREATE VIRTUAL TABLE IF NOT EXISTS words_fts USING fts5(
    english, content='words', content_rowid='rowid', tokenize='trigram');
INSERT INTO words_fts(words_fts) VALUES('rebuild');
CREATE VIRTUAL TABLE IF NOT EXISTS sense_translations_fts USING fts5(
    meaning, content='sense_translations', content_rowid='rowid', tokenize='trigram');
INSERT INTO sense_translations_fts(sense_translations_fts) VALUES('rebuild');
