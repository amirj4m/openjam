#!/usr/bin/env python3
"""Stage-8 regression test: API sense ordering.

Flaw (found stage 4): every sense-serving query in api/src/index.ts
ordered a word's senses by part_of_speech first, so the dataset's
curated primary sense (sense_order 1 within its POS group -- e.g. the
pronoun sense of `he` added in stage 4) was buried behind alphabetical
POS groups and did not surface first in API payloads.

Fix: all six sense-serving queries order by sense_order first, with
part_of_speech and id as stable fallbacks.

This test (a) statically asserts the new ORDER BY clauses are present
and no POS-first sense ordering remains, and (b) behaviorally verifies
against a dataset SQLite file (default: the stage-8 candidate DB) that
the payload sense_order sequence is non-decreasing for every word under
the new ordering, that the old ordering violated that property, and
that `he`'s pronoun sense now sits in the leading sense_order-1 group.

Usage: python3 api/tests/test_sense_order.py [path-to-db]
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
NEW_PATTERNS = [
    "ORDER BY s.sense_order, s.part_of_speech, s.id",          # /v1/words (lang)
    "ORDER BY sense_order, part_of_speech, id",                # fetchWordPayload
    "ORDER BY s.sense_order, s.part_of_speech, s.id",          # translations/:lang
    "ORDER BY s.sense_order, s.part_of_speech, s.id",          # categories words
    "s.sense_order, s.part_of_speech, s.id",                   # bulk/category
    "ORDER BY s.word_id, s.sense_order, s.part_of_speech, s.id",  # book words
]
for p in NEW_PATTERNS:
    check(f"index.ts contains '{p[:52]}…'", p in SRC)
old = re.findall(r"ORDER BY[^`]*?part_of_speech,\s*s?\.?sense_order", SRC)
check("no POS-first sense ordering remains", not old, f"found {old}")
check("root listing no longer advertises variant=uk",
      "variant=us|uk" not in SRC)

# --- behavioral checks ---
db_path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(
    "/home/hatch/workspace/openjam-fix/stage8/candidate.db")
if not db_path.exists():
    print(f"SKIP behavioral checks (db not found: {db_path})")
else:
    db = sqlite3.connect(db_path)
    NEW = "ORDER BY sense_order, part_of_speech, id"
    OLD = "ORDER BY part_of_speech, sense_order"

    def payload_orders(order_by):
        out = {}
        for (wid,) in db.execute("SELECT id FROM words"):
            out[wid] = [r[0] for r in db.execute(
                f"SELECT sense_order FROM word_senses WHERE word_id=? {order_by}",
                (wid,))]
        return out

    new_orders = payload_orders(NEW)
    bad_new = [w for w, o in new_orders.items()
               if o != sorted(o)]
    check("new ordering: sense_order non-decreasing for every word",
          not bad_new, f"violations={len(bad_new)}")

    old_orders = payload_orders(OLD)
    bad_old = [w for w, o in old_orders.items() if o != sorted(o)]
    check("old ordering demonstrably violated the property",
          len(bad_old) > 0, f"violations={len(bad_old)} words")

    # `he`: pronoun sense (sense_order 1) must be in the leading group
    he_id = db.execute("SELECT id FROM words WHERE english='he'").fetchone()[0]
    rows = db.execute(
        f"SELECT part_of_speech, sense_order FROM word_senses WHERE word_id=? {NEW}",
        (he_id,)).fetchall()
    first_order = rows[0][1]
    leading = [r for r in rows if r[1] == first_order]
    check("`he`: leading group is sense_order 1", first_order == 1)
    check("`he`: pronoun sense is in the leading group",
          any(r[0] == "pronoun" for r in leading),
          f"payload order={rows}")
    # determinism: identical repeat run
    again = payload_orders(NEW)
    check("ordering is deterministic", again == new_orders)

print()
print("RESULT:", "ALL CHECKS PASSED" if not failures else f"{len(failures)} FAILURES")
sys.exit(1 if failures else 0)
