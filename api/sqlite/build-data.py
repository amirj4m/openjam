"""
Build api/sqlite/data.sql from the canonical JSON files in data/json/.

D1 has practical limits on a single SQL statement (~1MB) and on the number
of statements per execute (~10k). We chunk multi-row INSERTs into batches
of 100 to stay well below both.

Output: api/sqlite/data.sql with categories, words, senses, translations,
word-category assignments, and dataset_meta rows.
"""

from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data" / "json"
OUT = ROOT / "api" / "sqlite" / "data.sql"

BATCH = 100


def lit(s) -> str:
    if s is None:
        return "NULL"
    return "'" + str(s).replace("'", "''") + "'"


def batched_insert(rows: list[str], header: str, suffix: str = "") -> list[str]:
    """Return a list of complete INSERT statements, each with up to BATCH rows."""
    statements = []
    for i in range(0, len(rows), BATCH):
        chunk = rows[i : i + BATCH]
        statements.append(header + "\n" + ",\n".join(chunk) + suffix + ";\n")
    return statements


def main() -> None:
    categories = json.loads((DATA / "categories.json").read_text(encoding="utf-8"))
    words = json.loads((DATA / "words_en.json").read_text(encoding="utf-8"))
    translations = json.loads(
        (DATA / "translations_fa.json").read_text(encoding="utf-8")
    )
    word_categories = json.loads(
        (DATA / "word_categories.json").read_text(encoding="utf-8")
    )
    phonetics_path = DATA / "phonetics.json"
    phonetics = (
        json.loads(phonetics_path.read_text(encoding="utf-8"))
        if phonetics_path.exists()
        else []
    )
    expressions_path = DATA / "expressions.json"
    expressions = (
        json.loads(expressions_path.read_text(encoding="utf-8"))
        if expressions_path.exists()
        else []
    )
    word_forms_path = DATA / "word_forms.json"
    word_forms = (
        json.loads(word_forms_path.read_text(encoding="utf-8"))
        if word_forms_path.exists()
        else []
    )

    # --- Optional books layer ---
    # Parsed from books/<slug>/meta.json + words.json. If the directory
    # is missing entirely, books tables stay empty (and can be dropped).
    books_dir = ROOT / "books"
    book_metas: list[dict] = []
    book_list_words: list[dict] = []
    if books_dir.exists():
        # Build english -> word_id map from core words.
        eng_to_id = {w["english"]: w["id"] for w in words}
        for book_dir in sorted(books_dir.iterdir()):
            if not book_dir.is_dir():
                continue
            meta_file = book_dir / "meta.json"
            words_file = book_dir / "words.json"
            if not (meta_file.exists() and words_file.exists()):
                continue
            meta = json.loads(meta_file.read_text(encoding="utf-8"))
            wpayload = json.loads(words_file.read_text(encoding="utf-8"))
            meta["word_count"] = len(wpayload.get("words", []))
            book_metas.append(meta)
            for w in wpayload.get("words", []):
                book_list_words.append({
                    "book_slug": meta["slug"],
                    "english": w["english"],
                    "word_id": eng_to_id.get(w["english"]),
                    "group_name": w.get("group"),
                    "sort_order": w.get("order"),
                })

    statements: list[str] = []

    # categories (word_count precomputed so the API never has to
    # GROUP BY over word_categories at request time)
    cat_counts: dict[str, int] = {}
    for wc in word_categories:
        cat_counts[wc["category_id"]] = cat_counts.get(wc["category_id"], 0) + 1
    cat_rows = [
        f"  ('{c['id']}', {lit(c['slug'])}, {lit(c['name_en'])}, "
        f"{cat_counts.get(c['id'], 0)})"
        for c in categories
    ]
    statements += batched_insert(
        cat_rows,
        "INSERT INTO categories (id, slug, name_en, word_count) VALUES",
        # Refresh the precomputed count on re-import without REPLACE
        # (which would cascade-delete word_categories rows).
        suffix="\nON CONFLICT(id) DO UPDATE SET word_count = excluded.word_count",
    )

    # words
    word_rows = [
        f"  ('{w['id']}', {lit(w['english'])}, "
        f"{w.get('frequency_rank') if w.get('frequency_rank') is not None else 'NULL'}, "
        f"{lit(w.get('level'))}, {lit(w.get('level_source'))}, {lit(w.get('source_list'))})"
        for w in words
    ]
    statements += batched_insert(
        word_rows,
        "INSERT OR IGNORE INTO words (id, english, frequency_rank, level, level_source, source_list) VALUES",
    )

    # senses
    sense_rows = []
    for w in words:
        for s in w["senses"]:
            sense_rows.append(
                f"  ('{s['id']}', '{w['id']}', {lit(s['part_of_speech'])}, "
                f"{s['sense_order']}, {lit(s['definition_en'])}, {lit(s.get('example_en'))})"
            )
    statements += batched_insert(
        sense_rows,
        "INSERT OR IGNORE INTO word_senses "
        "(id, word_id, part_of_speech, sense_order, definition_en, example_en) VALUES",
    )

    # translations
    trans_rows = [
        f"  ('{t['id']}', '{t['sense_id']}', {lit(t['language_code'])}, "
        f"{lit(t['meaning'])}, {lit(t.get('example'))})"
        for t in translations
    ]
    statements += batched_insert(
        trans_rows,
        "INSERT OR IGNORE INTO sense_translations "
        "(id, sense_id, language_code, meaning, example) VALUES",
    )

    # word_categories
    # frequency_rank is denormalized from words so category lists can be
    # served in frequency order from idx_wc_cat_freq without reading and
    # sorting the whole category on every page. level + english are
    # denormalized for the same reason for level+category lists
    # (idx_wc_cat_level_freq; english reproduces the old tie order).
    rank_by_word = {w["id"]: w.get("frequency_rank") for w in words}
    level_by_word = {w["id"]: w.get("level") for w in words}
    english_by_word = {w["id"]: w["english"] for w in words}
    wc_rows = [
        f"  ('{wc['word_id']}', '{wc['category_id']}', "
        f"{rank_by_word.get(wc['word_id']) if rank_by_word.get(wc['word_id']) is not None else 'NULL'}, "
        f"{lit(level_by_word.get(wc['word_id']))}, {lit(english_by_word.get(wc['word_id']))})"
        for wc in word_categories
    ]
    statements += batched_insert(
        wc_rows,
        "INSERT OR IGNORE INTO word_categories (word_id, category_id, frequency_rank, level, english) VALUES",
    )

    # word_phonetics (audio URLs + optional IPA)
    if phonetics:
        ph_rows = [
            f"  ('{p['word_id']}', '{p['variant']}', {lit(p.get('ipa'))}, {lit(p.get('audio_url'))})"
            for p in phonetics
        ]
        statements += batched_insert(
            ph_rows,
            "INSERT OR REPLACE INTO word_phonetics (word_id, variant, ipa, audio_url) VALUES",
        )

    # word_forms (inflections mapped back to lemmas)
    if word_forms:
        wf_rows = [
            f"  ({lit(f['form'])}, '{f['word_id']}', {lit(f.get('form_type'))})"
            for f in word_forms
        ]
        statements += batched_insert(
            wf_rows,
            "INSERT OR IGNORE INTO word_forms (form, word_id, form_type) VALUES",
        )

    # expressions (multiword expressions / phrasal verbs, stage 9; the
    # tables are created by schema.sql -- parallel to the word tables and
    # linked to the head verb's words row)
    if expressions:
        expr_rows = [
            f"  ('{e['id']}', {lit(e['english'])}, '{e['head_word_id']}', "
            f"{e.get('frequency_rank') if e.get('frequency_rank') is not None else 'NULL'}, "
            f"{lit(e.get('level'))}, {lit(e.get('source_list'))})"
            for e in expressions
        ]
        statements += batched_insert(
            expr_rows,
            "INSERT OR IGNORE INTO expressions "
            "(id, english, head_word_id, frequency_rank, level, source_list) VALUES",
        )
        esense_rows = []
        etrans_rows = []
        ephon_rows = []
        for e in expressions:
            for s in e["senses"]:
                esense_rows.append(
                    f"  ('{s['id']}', '{e['id']}', {s['sense_order']}, "
                    f"{lit(s['definition_en'])}, {lit(s.get('example_en'))})"
                )
                for t in s.get("translations", []):
                    etrans_rows.append(
                        f"  ('{t['id']}', '{s['id']}', {lit(t['language_code'])}, "
                        f"{lit(t['meaning'])}, {lit(t.get('example'))})"
                    )
            for p in e.get("phonetics", []):
                ephon_rows.append(
                    f"  ('{e['id']}', '{p['variant']}', {lit(p.get('ipa'))}, "
                    f"{lit(p.get('audio_url'))})"
                )
        statements += batched_insert(
            esense_rows,
            "INSERT OR IGNORE INTO expression_senses "
            "(id, expression_id, sense_order, definition_en, example_en) VALUES",
        )
        statements += batched_insert(
            etrans_rows,
            "INSERT OR IGNORE INTO expression_translations "
            "(id, sense_id, language_code, meaning, example) VALUES",
        )
        statements += batched_insert(
            ephon_rows,
            "INSERT OR REPLACE INTO expression_phonetics "
            "(expression_id, variant, ipa, audio_url) VALUES",
        )

    # book_lists (optional layer)
    if book_metas:
        bl_rows = [
            "  ({slug}, {name_en}, {name_fa}, {desc}, {src}, {wc}, {hg}, {gl}, {glfa})".format(
                slug=lit(b["slug"]),
                name_en=lit(b["name_en"]),
                name_fa=lit(b.get("name_fa")),
                desc=lit(b.get("description")),
                src=lit(b.get("source_attribution")),
                wc=b["word_count"],
                hg=1 if b.get("has_groups") else 0,
                gl=lit(b.get("group_label")),
                glfa=lit(b.get("group_label_fa")),
            )
            for b in book_metas
        ]
        statements += batched_insert(
            bl_rows,
            "INSERT OR REPLACE INTO book_lists (slug, name_en, name_fa, description, "
            "source_attribution, word_count, has_groups, group_label, group_label_fa) VALUES",
        )

    # book_list_words (optional layer)
    if book_list_words:
        blw_rows = [
            "  ({slug}, {eng}, {wid}, {grp}, {ord})".format(
                slug=lit(r["book_slug"]),
                eng=lit(r["english"]),
                wid=f"'{r['word_id']}'" if r.get("word_id") else "NULL",
                grp=lit(r.get("group_name")),
                ord=r.get("sort_order") if r.get("sort_order") is not None else "NULL",
            )
            for r in book_list_words
        ]
        statements += batched_insert(
            blw_rows,
            "INSERT OR REPLACE INTO book_list_words "
            "(book_slug, english, word_id, group_name, sort_order) VALUES",
        )

    # dataset_meta (word_count / level_count:* are precomputed aggregates
    # the API reads instead of COUNT(*) over the words table per request)
    level_counts: dict[str, int] = {}
    for w in words:
        if w.get("level"):
            level_counts[w["level"]] = level_counts.get(w["level"], 0) + 1
    # level_category_count:<level>:<slug> for every level x category
    # combination (zero-filled, so the API can tell "known zero" apart
    # from "not built") -- /v1/words?level&category reads these instead
    # of COUNTing the join per request.
    slug_by_cat_id = {c["id"]: c["slug"] for c in categories}
    lc_counts: dict[tuple[str, str], int] = {
        (level, c["slug"]): 0 for level in level_counts for c in categories
    }
    for wc in word_categories:
        level = level_by_word.get(wc["word_id"])
        if level:
            key = (level, slug_by_cat_id[wc["category_id"]])
            lc_counts[key] = lc_counts.get(key, 0) + 1
    meta = [
        ("schema_version", "1.0.0"),
        ("dataset_version", "0.8.15"),
        ("license", "MIT"),
        ("homepage", "https://github.com/amirj4m/openjam"),
        (
            "source_attribution",
            "WordNet 3.1 (Princeton), wordfreq, AI translations (Claude), "
            "CEFR-J Wordlist 1.5 (Tono Laboratory, TUFS) for measured levels",
        ),
        ("word_count", str(len(words))),
        ("expression_count", str(len(expressions))),
        (
            "level_measured_count",
            str(sum(1 for w in words if w.get("level_source") == "cefr-j")),
        ),
        (
            "level_measured_source",
            "CEFR-J Wordlist Version 1.5 (Tono Laboratory, Tokyo University of Foreign Studies)",
        ),
    ] + [
        (f"level_count:{level}", str(count))
        for level, count in sorted(level_counts.items())
    ] + [
        (f"level_category_count:{level}:{slug}", str(count))
        for (level, slug), count in sorted(lc_counts.items())
    ]
    meta_rows = [f"  ({lit(k)}, {lit(v)})" for k, v in meta]
    statements += batched_insert(
        meta_rows,
        "INSERT OR REPLACE INTO dataset_meta (key, value) VALUES",
    )

    # FTS5 trigram indexes for /v1/search mode=contains (the tables are
    # created by schema.sql; 'rebuild' fills them from the base tables).
    statements += [
        "INSERT INTO words_fts(words_fts) VALUES('rebuild');\n",
        "INSERT INTO sense_translations_fts(sense_translations_fts) VALUES('rebuild');\n",
    ]

    OUT.parent.mkdir(parents=True, exist_ok=True)
    with OUT.open("w", encoding="utf-8", newline="\n") as f:
        f.write("-- Openjam D1 data dump (auto-generated by build-data.py)\n\n")
        f.writelines(statements)

    print(f"Wrote {OUT.relative_to(ROOT)}")
    print(f"  {len(categories)} categories")
    print(f"  {len(words)} words")
    print(f"  {len(sense_rows)} senses")
    print(f"  {len(translations)} translations")
    print(f"  {len(word_categories)} word-category assignments")
    print(f"  {len(phonetics)} phonetics rows")
    print(f"  {len(word_forms)} word forms")
    print(f"  {len(book_metas)} books, {len(book_list_words)} book-word memberships")
    print(f"  {len(statements)} SQL statements")


if __name__ == "__main__":
    main()
