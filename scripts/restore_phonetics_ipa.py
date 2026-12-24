"""
Restore IPA values in data/json/phonetics.json from the pre-reconcile backup.

generate_audio.py writes ipa=None for freshly generated rows. The dropped
phantom rows in phonetics.json.bak still carry the IPA authored for those
words in earlier stages. This fills any null ipa in the current file from
the backup, keyed by (word_id, variant). Nothing else is changed.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def main() -> int:
    phonetics_path = ROOT / "data" / "json" / "phonetics.json"
    backup_path = ROOT / "data" / "json" / "phonetics.json.bak"
    if not backup_path.exists():
        print(f"ERROR: backup not found: {backup_path}", file=sys.stderr)
        return 2

    current = json.loads(phonetics_path.read_text(encoding="utf-8"))
    backup = json.loads(backup_path.read_text(encoding="utf-8"))
    bak_ipa = {
        (p["word_id"], p["variant"]): p.get("ipa")
        for p in backup
        if p.get("ipa")
    }

    filled = 0
    for p in current:
        if not p.get("ipa"):
            ipa = bak_ipa.get((p["word_id"], p["variant"]))
            if ipa:
                p["ipa"] = ipa
                filled += 1

    phonetics_path.write_text(
        json.dumps(current, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(f"rows: {len(current)}  ipa filled from backup: {filled}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
