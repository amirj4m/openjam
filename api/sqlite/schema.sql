-- Openjam D1 (SQLite) schema, v1.0.0
-- Mirrors the canonical Postgres schema in data/sql/schema.sql with
-- SQLite-friendly types and no Postgres-specific features (regex CHECK,
-- TIMESTAMPTZ, gen_random_uuid). UUIDs come from the build script.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS words (
    id              TEXT PRIMARY KEY,
    english         TEXT NOT NULL UNIQUE,
    frequency_rank  INTEGER,
    level           TEXT CHECK (level IS NULL OR level IN ('A1','A2','B1','B2','C1','C2')),
    level_source    TEXT CHECK (level_source IS NULL OR level_source IN ('cefr-j', 'frequency')),
    source_list     TEXT,
    created_at      TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_words_frequency_rank ON words (frequency_rank);
CREATE INDEX IF NOT EXISTS idx_words_level          ON words (level);
CREATE INDEX IF NOT EXISTS idx_words_source_list    ON words (source_list);
-- Covering indexes for the API's list ordering
-- (ORDER BY frequency_rank IS NULL, frequency_rank). Without them D1 scans
-- and sorts the whole words table per request, which is billed as ~20k
-- rows read; with them a LIMIT 50 page reads ~50 rows.
CREATE INDEX IF NOT EXISTS idx_words_freq_english
    ON words (frequency_rank, english, level, id);
CREATE INDEX IF NOT EXISTS idx_words_freq_order
    ON words ((frequency_rank IS NULL), frequency_rank, english, level, id);
CREATE INDEX IF NOT EXISTS idx_words_level_freq_order
    ON words (level, (frequency_rank IS NULL), frequency_rank, english, id);

CREATE TABLE IF NOT EXISTS word_senses (
    id              TEXT PRIMARY KEY,
    word_id         TEXT NOT NULL REFERENCES words(id) ON DELETE CASCADE,
    part_of_speech  TEXT NOT NULL CHECK (part_of_speech IN (
        'noun','verb','adjective','adverb','pronoun',
        'preposition','conjunction','interjection','determiner','numeral'
    )),
    sense_order     INTEGER NOT NULL DEFAULT 1,
    definition_en   TEXT NOT NULL,
    example_en      TEXT,
    created_at      TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (word_id, part_of_speech, sense_order)
);

CREATE INDEX IF NOT EXISTS idx_word_senses_word_id        ON word_senses (word_id);
CREATE INDEX IF NOT EXISTS idx_word_senses_part_of_speech ON word_senses (part_of_speech);

CREATE TABLE IF NOT EXISTS sense_translations (
    id              TEXT PRIMARY KEY,
    sense_id        TEXT NOT NULL REFERENCES word_senses(id) ON DELETE CASCADE,
    language_code   TEXT NOT NULL,
    meaning         TEXT NOT NULL,
    example         TEXT,
    created_at      TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (sense_id, language_code)
);

CREATE INDEX IF NOT EXISTS idx_sense_translations_sense_id      ON sense_translations (sense_id);
CREATE INDEX IF NOT EXISTS idx_sense_translations_language_code ON sense_translations (language_code);
-- Reverse prefix search / autocomplete by meaning within a language.
CREATE INDEX IF NOT EXISTS idx_sense_translations_lang_meaning
    ON sense_translations (language_code, meaning, sense_id);

CREATE TABLE IF NOT EXISTS word_phonetics (
    word_id     TEXT NOT NULL REFERENCES words(id) ON DELETE CASCADE,
    variant     TEXT NOT NULL CHECK (variant IN ('uk','us','general')),
    ipa         TEXT,
    audio_url   TEXT,
    created_at  TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (word_id, variant)
);

CREATE TABLE IF NOT EXISTS word_forms (
    form        TEXT NOT NULL,
    word_id     TEXT NOT NULL REFERENCES words(id) ON DELETE CASCADE,
    form_type   TEXT,
    created_at  TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (form, word_id, form_type)
);

CREATE INDEX IF NOT EXISTS idx_word_forms_form    ON word_forms (form);
CREATE INDEX IF NOT EXISTS idx_word_forms_word_id ON word_forms (word_id);

CREATE TABLE IF NOT EXISTS categories (
    id          TEXT PRIMARY KEY,
    slug        TEXT NOT NULL UNIQUE,
    name_en     TEXT NOT NULL,
    parent_id   TEXT REFERENCES categories(id) ON DELETE SET NULL,
    -- Precomputed at build time (build-data.py) so /v1/categories does not
    -- GROUP BY over all of word_categories on every request.
    word_count  INTEGER,
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_categories_parent_id ON categories (parent_id);

CREATE TABLE IF NOT EXISTS word_categories (
    word_id     TEXT NOT NULL REFERENCES words(id) ON DELETE CASCADE,
    category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    frequency_rank INTEGER,
    -- level + english are denormalized from words (build-data.py) so
    -- level+category lists can be served from idx_wc_cat_level_freq in
    -- the old plan's exact order (frequency_rank, then english ties).
    level       TEXT,
    english     TEXT,
    created_at  TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (word_id, category_id)
);

CREATE INDEX IF NOT EXISTS idx_word_categories_category_id ON word_categories (category_id);
-- Denormalized frequency order for category word lists. Without it every
-- category page reads the whole category and sorts (~11k rows for the
-- largest); with it a page reads ~offset+limit index rows.
-- word_categories.frequency_rank is copied from words at build/migration
-- time (build-data.py); the dataset is static between releases.
CREATE INDEX IF NOT EXISTS idx_wc_cat_freq
    ON word_categories (category_id, (frequency_rank IS NULL), frequency_rank, word_id);
-- Level+category lists: same idea, filtered by the denormalized level.
-- english is in the key because the previous (words-driven) plan broke
-- frequency_rank ties by english; without it tied pairs would swap.
CREATE INDEX IF NOT EXISTS idx_wc_cat_level_freq
    ON word_categories (category_id, level, (frequency_rank IS NULL), frequency_rank, english, word_id);

-- FTS5 trigram indexes for /v1/search mode=contains. External-content
-- tables; the API narrows to FTS candidates and keeps the original LIKE
-- as an exact filter, so results match the old scan. Populated by
-- build-data.py ('rebuild'); see migrate-wc-level-and-search-fts.sql
-- for existing databases.
CREATE VIRTUAL TABLE IF NOT EXISTS words_fts USING fts5(
    english, content='words', content_rowid='rowid', tokenize='trigram');
CREATE VIRTUAL TABLE IF NOT EXISTS sense_translations_fts USING fts5(
    meaning, content='sense_translations', content_rowid='rowid', tokenize='trigram');

-- --- Books layer (optional, droppable without affecting core) ---
CREATE TABLE IF NOT EXISTS book_lists (
    slug                TEXT PRIMARY KEY,
    name_en             TEXT NOT NULL,
    name_fa             TEXT,
    description         TEXT,
    source_attribution  TEXT,
    word_count          INTEGER,
    has_groups          INTEGER DEFAULT 0,
    group_label         TEXT,
    group_label_fa      TEXT,
    created_at          TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS book_list_words (
    book_slug   TEXT NOT NULL REFERENCES book_lists(slug) ON DELETE CASCADE,
    english     TEXT NOT NULL,
    word_id     TEXT REFERENCES words(id) ON DELETE SET NULL,
    group_name  TEXT,
    sort_order  INTEGER,
    PRIMARY KEY (book_slug, english)
);

CREATE INDEX IF NOT EXISTS idx_book_list_words_word_id ON book_list_words (word_id);
CREATE INDEX IF NOT EXISTS idx_book_list_words_group  ON book_list_words (book_slug, group_name);

CREATE TABLE IF NOT EXISTS dataset_meta (
    key         TEXT PRIMARY KEY,
    value       TEXT NOT NULL,
    updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ---------------------------------------------------------------------------
-- Multiword expressions (stage 9, dataset 0.8.9): phrasal verbs and other
-- multiword expressions. The dataset's lemma convention is single-token
-- (words.english has no spaces), so expressions live in parallel tables
-- with the same shape as the word tables and link to their head verb's
-- words row via head_word_id. Existing tables and payloads are untouched.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS expressions (
    id             TEXT PRIMARY KEY,
    english        TEXT NOT NULL UNIQUE,
    head_word_id   TEXT NOT NULL REFERENCES words(id),
    frequency_rank INTEGER,
    level          TEXT,
    source_list    TEXT,
    created_at     TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at     TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS expression_senses (
    id            TEXT PRIMARY KEY,
    expression_id TEXT NOT NULL REFERENCES expressions(id),
    sense_order   INTEGER NOT NULL,
    definition_en TEXT NOT NULL,
    example_en    TEXT,
    created_at    TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS expression_translations (
    id            TEXT PRIMARY KEY,
    sense_id      TEXT NOT NULL REFERENCES expression_senses(id),
    language_code TEXT NOT NULL,
    meaning       TEXT NOT NULL,
    example       TEXT,
    created_at    TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at    TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (sense_id, language_code)
);

CREATE TABLE IF NOT EXISTS expression_phonetics (
    expression_id TEXT NOT NULL REFERENCES expressions(id),
    variant       TEXT NOT NULL,
    ipa           TEXT,
    audio_url     TEXT,
    created_at    TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (expression_id, variant)
);

CREATE INDEX IF NOT EXISTS idx_expr_head  ON expressions (head_word_id);
CREATE INDEX IF NOT EXISTS idx_expr_rank  ON expressions (frequency_rank);
CREATE INDEX IF NOT EXISTS idx_esense_expr ON expression_senses (expression_id);
CREATE INDEX IF NOT EXISTS idx_etrans_sense ON expression_translations (sense_id);
