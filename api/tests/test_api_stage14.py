#!/usr/bin/env python3
"""Stage-14 regression test: API level_source exposure + expressions paging.

Stage 11 put `words.level_source` ('cefr-j' = measured CEFR vs
'frequency' = derived band) into the data, but no API payload served
it, so consumers could not honestly distinguish measured levels from
bands. Stage 12 flagged the /v1/expressions list as heavy: it hydrated
every entry with 4 sequential D1 queries per expression (~600 round
trips for the full 151, ~29 s live).

Fix (api/src/index.ts):
- `level_source` is selected and returned everywhere a word payload or
  list row carries `level`: fetchWordPayload (covers /v1/words/:english
  and /v1/random), /v1/words, /v1/categories/:slug/words, /v1/search
  (both directions), /v1/bulk/category/:slug, /v1/books/:slug/words.
- /v1/expressions hydrates a page with chunked batch IN queries
  (hydrateExpressionPayloads, 90 ids per statement, under D1's ~100
  bound-parameter limit) instead of per-expression queries; the full
  payload shape is unchanged (verified byte-identical against the old
  implementation in the stage-14 live-local run). Pagination meta gains
  `detail`, `has_more`, `next_offset`; `detail=summary` returns index
  rows only (id/english/frequency_rank/level/source_list/head_word).

This test (a) statically asserts the new code is present in
api/src/index.ts and no payload lost its `level` field, and
(b) behaviorally verifies against a dataset SQLite file that
level_source is fully populated with only the two documented values
and that the expressions tables the batched hydration reads are
complete for every expression.

Usage: python3 api/tests/test_api_stage14.py [path-to-db]
"""
import sqlite3
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
SRC = (REPO / "api/src/index.ts").read_text(encoding="utf-8")

failures = []


def check(name, cond, detail=""):
    print(("PASS " if cond else "FAIL ") + name + (f"  {detail}" if detail else ""))
    if not cond:
        failures.append(name)


# --- static checks ---
for pat in [
    "level, level_source, source_list FROM words WHERE english = ?",  # fetchWordPayload
    "w.level, w.level_source",                                        # word lists
    "level_source: w.level_source",                                   # list row mapping
    "level, level_source\n         FROM words",                       # search (en)
    "w.level, w.level_source,",                                       # search (fa) + bulk
    "level_source: r.level_source",                                   # book words mapping
    "async function hydrateExpressionPayloads(",                      # batched hydration
    "async function inChunks<T>(",                                    # chunked IN helper
    'c.req.query("detail") === "summary"',                            # summary mode
    "has_more: hasMore",                                              # pagination meta
    "next_offset: hasMore ? offset + data.length : null",
]:
    check(f"static: present {pat[:52]!r}", pat in SRC)

check(
    "static: single-phrase endpoint reuses the batch hydrator",
    "await hydrateExpressionPayloads(db, [expr])" in SRC,
)
check(
    "static: no per-expression hydration loop remains in the list handler",
    "for (const r of results) {\n    const payload = await fetchExpressionPayload" not in SRC,
)
# pre-existing routes must all still be there (additive change only)
for route in [
    'app.get("/v1/meta"', 'app.get("/v1/words"', 'app.get("/v1/words/:english"',
    'app.get("/v1/expressions"', 'app.get("/v1/expressions/:phrase"',
    'app.get("/v1/lookup"', 'app.get("/v1/random"', 'app.get("/v1/categories"',
    'app.get("/v1/search"', 'app.get("/v1/autocomplete"', 'app.get("/v1/bulk/manifest"',
    'app.get("/v1/bulk/category/:slug"', 'app.get("/v1/books/:slug/words"',
]:
    check(f"static: existing route kept {route}", route in SRC)

# --- behavioral checks ---
db_path = Path(sys.argv[1]) if len(sys.argv) > 1 else (
    REPO.parent / "stage11" / "candidate.db")
if not db_path.exists():
    print(f"SKIP behavioral checks (db not found: {db_path})")
else:
    db = sqlite3.connect(str(db_path))

    total, measured, banded, other = db.execute(
        """SELECT COUNT(*),
                  SUM(level_source = 'cefr-j'),
                  SUM(level_source = 'frequency'),
                  SUM(level_source IS NULL OR level_source NOT IN ('cefr-j', 'frequency'))
           FROM words"""
    ).fetchone()
    check("db: every word carries level_source", other == 0,
          f"total={total} cefr-j={measured} frequency={banded} other={other}")
    meta_count = db.execute(
        "SELECT value FROM dataset_meta WHERE key = 'level_measured_count'"
    ).fetchone()
    check("db: measured count matches dataset_meta",
          meta_count is not None and int(meta_count[0]) == measured,
          f"meta={meta_count[0] if meta_count else None} actual={measured}")

    n_expr, incomplete = db.execute(
        """SELECT COUNT(*),
                  SUM(NOT EXISTS (SELECT 1 FROM expression_senses s WHERE s.expression_id = e.id)
                      OR NOT EXISTS (SELECT 1 FROM expression_phonetics p WHERE p.expression_id = e.id)
                      OR NOT EXISTS (SELECT 1 FROM words w WHERE w.id = e.head_word_id))
           FROM expressions e"""
    ).fetchone()
    check("db: every expression hydratable (senses, phonetics, head word)",
          incomplete == 0, f"expressions={n_expr} incomplete={incomplete}")

print()
if failures:
    print(f"TEST: FAIL ({len(failures)} failures)")
    sys.exit(1)
print("TEST: PASS")
