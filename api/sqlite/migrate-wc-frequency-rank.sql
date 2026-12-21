-- One-time live D1 migration for the category-list rows_read fix.
-- Run BEFORE deploying the matching API code (the new queries reference
-- word_categories.frequency_rank). Writes ~41,439 rows once.
ALTER TABLE word_categories ADD COLUMN frequency_rank INTEGER;
UPDATE word_categories
   SET frequency_rank = (SELECT frequency_rank FROM words
                          WHERE words.id = word_categories.word_id);
CREATE INDEX IF NOT EXISTS idx_wc_cat_freq
    ON word_categories (category_id, (frequency_rank IS NULL), frequency_rank, word_id);
