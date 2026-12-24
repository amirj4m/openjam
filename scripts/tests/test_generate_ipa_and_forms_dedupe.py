#!/usr/bin/env python3
"""Regression test for the stage-8 fix in scripts/generate_ipa_and_forms.py.

Bug (found stage 4, fixed stage 8): the generator de-duplicated inflected
forms on (form, word_id) and its word_forms SQL writer emitted
ON CONFLICT (form, word_id). Since stage 4 the word_forms primary key is
(form, word_id, form_type), because one surface can carry two labels --
'made' is both the past and the past_participle of 'make'. The old code
would silently collapse those rows on any regeneration.

This test stubs eng_to_ipa / lemminflect (not installed everywhere) with
the real lemminflect output shape for 'make', then exercises the actual
generator functions: generate_forms -> collect_all_forms ->
write_word_forms_sql. Run: python3 scripts/tests/test_generate_ipa_and_forms_dedupe.py
"""
import importlib.util
import json
import sys
import tempfile
import types
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

# --- stubs (only the surface the generator touches) ---
fake_ipa = types.ModuleType("eng_to_ipa")
fake_ipa.convert = lambda w: w  # safe_ipa treats "== word" as unresolved
sys.modules["eng_to_ipa"] = fake_ipa

fake_lem = types.ModuleType("lemminflect")
def _getAllInflections(lemma, upos=None):
    if lemma == "make" and upos == "VERB":
        return {
            "VB": ("make",),
            "VBD": ("made",),
            "VBG": ("making",),
            "VBN": ("made",),   # same surface as VBD, different function
            "VBP": ("make",),
            "VBZ": ("makes",),
        }
    return {}
fake_lem.getAllInflections = _getAllInflections
sys.modules["lemminflect"] = fake_lem

spec = importlib.util.spec_from_file_location(
    "generate_ipa_and_forms", ROOT / "scripts" / "generate_ipa_and_forms.py")
gen = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gen)

failures = []
def check(name, cond, detail=""):
    print(("PASS " if cond else "FAIL ") + name + (f"  {detail}" if detail else ""))
    if not cond:
        failures.append(name)

# 1) generate_forms itself yields both labels for 'made'
forms = gen.generate_forms("make", "verb")
check("generate_forms yields ('made','past')", ("made", "past") in forms)
check("generate_forms yields ('made','past_participle')",
      ("made", "past_participle") in forms)

# 2) collect_all_forms keeps BOTH rows (the regression: old 2-key dedupe
#    kept only the first and dropped the other label)
word = {"id": "00000000-0000-5000-8000-000000000001", "english": "make",
        "senses": [{"part_of_speech": "verb"}]}
rows = gen.collect_all_forms([word])
made = sorted(r["form_type"] for r in rows if r["form"] == "made")
check("collect_all_forms keeps both 'made' rows",
      made == ["past", "past_participle"], f"got {made}")
keys = [(r["form"], r["word_id"], r["form_type"]) for r in rows]
check("no duplicate (form, word_id, form_type) keys",
      len(keys) == len(set(keys)))

# 3) the SQL writer emits the 3-column conflict target and both rows
with tempfile.TemporaryDirectory() as td:
    out = Path(td) / "word_forms.sql"
    gen.write_word_forms_sql(out, rows)
    sql = out.read_text(encoding="utf-8")
check("SQL uses ON CONFLICT (form, word_id, form_type)",
      "ON CONFLICT (form, word_id, form_type) DO NOTHING" in sql)
check("SQL does not use the old 2-column conflict target",
      "ON CONFLICT (form, word_id) DO NOTHING" not in sql)
check("SQL contains both 'made' rows",
      sql.count("'made'") == 2, f"count={sql.count(chr(39)+'made'+chr(39))}")

# 4) data-side guard: the committed word_forms.json still carries both
#    labels for made -> make (stage 4's fix must survive in the data too)
wf = json.loads((ROOT / "data/json/word_forms.json").read_text(encoding="utf-8"))
words = {w["english"]: w["id"]
         for w in json.loads((ROOT / "data/json/words_en.json").read_text(encoding="utf-8"))}
made_rows = sorted(r["form_type"] for r in wf
                   if r["form"] == "made" and r["word_id"] == words["make"])
check("committed word_forms.json: made -> past + past_participle",
      made_rows == ["past", "past_participle"], f"got {made_rows}")
both = {(r["form"], r["word_id"]) for r in wf
        if sum(1 for x in wf if x["form"] == r["form"] and x["word_id"] == r["word_id"]) > 1}
check("committed word_forms.json has both-labels forms", len(both) >= 83,
      f"{len(both)} forms")

print()
print("RESULT:", "ALL CHECKS PASSED" if not failures else f"{len(failures)} FAILURES")
sys.exit(1 if failures else 0)
