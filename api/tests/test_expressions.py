#!/usr/bin/env python3
"""Stage-9 regression test: multiword expressions (phrasal verbs).

Design (stage 9): words.english is single-token by dataset convention,
so phrasal verbs live in parallel tables (expressions,
expression_senses, expression_translations, expression_phonetics)
linked to the head verb's words row via head_word_id. Serving is
additive: new GET /v1/expressions and GET /v1/expressions/:phrase
endpoints, an `expressions` array on the head verb's word payload, and
an `expressions` entry in the bulk manifest. No existing route or
payload field was removed or changed.

This test (a) statically asserts the new routes/helpers are present in
api/src/index.ts and the pre-existing routes are all still present, and
(b) behaviorally verifies against a dataset SQLite file (default: the
stage-9 candidate DB) that every expression resolves its head word,
carries complete senses/translations/phonetics, and that each
expression's level equals cefr_for_rank(placement rank).

Usage: python3 api/tests/test_expressions.py [path-to-db]
"""
import re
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
    'app.get("/v1/expressions", async (c) => {',
    'app.get("/v1/expressions/:phrase", async (c) => {',
    "async function fetchExpressionPayload(",
    "expressions: `${ghRaw}/expressions.json`",
    "WHERE head_word_id = ? ORDER BY frequency_rank, english",
]:
    check(f"static: present {pat[:48]!r}", pat in SRC)

# pre-existing routes must all still be there (additive change only)
for route in [
    'app.get("/v1/meta"', 'app.get("/v1/words"', 'app.get("/v1/words/:english"',
    'app.get("/v1/words/:english/audio"', 'app.get("/v1/words/:english/translations/:lang"',
    'app.get("/v1/lookup"', 'app.get("/v1/random"', 'app.get("/v1/categories"',
    'app.get("/v1/search"', 'app.get("/v1/autocomplete"', 'app.get("/v1/bulk/manifest"',
]:
    check(f"static: existing route kept {route}", route in SRC)

# --- behavioral checks ---
db_path = Path(sys.argv[1]) if len(sys.argv) > 1 else (
    REPO.parent / "stage9" / "candidate.db")
db = sqlite3.connect(str(db_path))

def cefr_for_rank(rank):
    if rank is None: return None
    if rank <= 500: return "A1"
    if rank <= 1500: return "A2"
    if rank <= 3000: return "B1"
    if rank <= 5000: return "B2"
    if rank <= 7000: return "C1"
    return "C2"

exprs = list(db.execute(
    "SELECT id, english, head_word_id, frequency_rank, level FROM expressions"))
check("db: expressions present", len(exprs) >= 100, str(len(exprs)))
word_ids = {r[0] for r in db.execute("SELECT id FROM words")}
check("db: every head_word_id resolves to a word",
      all(e[2] in word_ids for e in exprs))
check("db: level == cefr_for_rank(rank) for all expressions",
      all(cefr_for_rank(e[3]) == e[4] for e in exprs))
check("db: english is a spaced phrase",
      all(re.fullmatch(r"[a-z]+( [a-z]+)+", e[1]) for e in exprs))

incomplete = []
for eid, eng, hid, rank, level in exprs:
    senses = list(db.execute(
        "SELECT id FROM expression_senses WHERE expression_id = ?", (eid,)))
    phon = db.execute(
        "SELECT ipa, audio_url FROM expression_phonetics WHERE expression_id = ? AND variant = 'us'",
        (eid,)).fetchone()
    if not senses or not phon or not phon[0] or not phon[1]:
        incomplete.append(eng)
        continue
    for (sid,) in senses:
        n = db.execute(
            "SELECT COUNT(*) FROM expression_translations WHERE sense_id = ? AND language_code = 'fa'",
            (sid,)).fetchone()[0]
        if n != 1:
            incomplete.append(f"{eng} (sense without fa)")
check("db: every expression complete (senses, fa, ipa, audio_url)",
      not incomplete, str(incomplete[:5]))

# head-verb payload linkage: 'get' must head several expressions
n_get = db.execute(
    "SELECT COUNT(*) FROM expressions e JOIN words w ON w.id = e.head_word_id WHERE w.english = 'get'"
).fetchone()[0]
check("db: head verb 'get' heads multiple expressions", n_get >= 5, str(n_get))

print("\nTEST:", "PASS" if not failures else f"FAIL {failures}")
sys.exit(1 if failures else 0)
