"""
Reconcile data/json/phonetics.json against the real R2 bucket contents.

Why: phonetics.json contains rows for words whose MP3 was never actually
uploaded to R2 (their audio_url was pre-registered by the data pipeline).
generate_audio.py trusts phonetics.json, so it would skip those words.
This script drops every phonetics row whose object is missing from the
bucket, so the next generate_audio.py run regenerates exactly the
missing files. A backup is written to data/json/phonetics.json.bak first.

Environment (same as generate_audio.py, read from repo-root .env):
  R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_ENDPOINT
"""

from __future__ import annotations

import json
import os
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PUBLIC_BASE_URL = "https://audio.openjam.amirj4m.com"
R2_BUCKET = "openjam-audio"


def load_env_file() -> None:
    env_path = ROOT / ".env"
    if not env_path.exists():
        return
    for line in env_path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and not os.environ.get(key):
            os.environ[key] = value


def main() -> int:
    load_env_file()
    for required in ("R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_ENDPOINT"):
        if not os.environ.get(required):
            print(f"ERROR: {required} is not set", file=sys.stderr)
            return 2

    import boto3

    r2 = boto3.client(
        "s3",
        endpoint_url=os.environ["R2_ENDPOINT"],
        aws_access_key_id=os.environ["R2_ACCESS_KEY_ID"],
        aws_secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"],
        region_name="auto",
    )

    print("Listing bucket objects ...", flush=True)
    keys: set[str] = set()
    token = None
    while True:
        kwargs = {"Bucket": R2_BUCKET, "MaxKeys": 1000}
        if token:
            kwargs["ContinuationToken"] = token
        resp = r2.list_objects_v2(**kwargs)
        for obj in resp.get("Contents", []):
            keys.add(obj["Key"])
        if not resp.get("IsTruncated"):
            break
        token = resp.get("NextContinuationToken")
    print(f"  {len(keys)} objects in bucket {R2_BUCKET}")

    phonetics_path = ROOT / "data" / "json" / "phonetics.json"
    phonetics = json.loads(phonetics_path.read_text(encoding="utf-8"))

    kept, dropped = [], []
    for p in phonetics:
        url = p.get("audio_url") or ""
        key = url[len(PUBLIC_BASE_URL) + 1:] if url.startswith(PUBLIC_BASE_URL + "/") else None
        if key is not None and key in keys:
            kept.append(p)
        elif key is None:
            kept.append(p)  # foreign URL shape: leave untouched
        else:
            dropped.append(p)

    print(f"phonetics rows: {len(phonetics)}  kept: {len(kept)}  dropped (file missing): {len(dropped)}")
    if dropped:
        sample = ", ".join(sorted({d['audio_url'].rsplit('/', 1)[-1] for d in dropped})[:15])
        print(f"  sample dropped: {sample}")

    backup = phonetics_path.with_suffix(".json.bak")
    shutil.copy2(phonetics_path, backup)
    phonetics_path.write_text(
        json.dumps(kept, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(f"backup: {backup}")
    print(f"wrote {phonetics_path} with {len(kept)} rows")
    return 0


if __name__ == "__main__":
    sys.exit(main())
