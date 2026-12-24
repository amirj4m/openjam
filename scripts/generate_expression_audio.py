"""
OpenJam expression (phrasal verb) audio generator.

Reads data/json/expressions.json. Each expression carries a pre-registered
phonetics entry with an audio_url like
  https://audio.openjam.amirj4m.com/us/call-back.mp3
whose file does not exist yet. For every such URL whose object is missing
from the R2 bucket, synthesize the phrase with Amazon Polly (Joanna,
en-US, neural) and upload it to exactly that key.

Resumable: objects already in the bucket are skipped.

Environment (repo-root .env, same as generate_audio.py):
  AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_REGION
  R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_ENDPOINT
"""

from __future__ import annotations

import json
import os
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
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
    for required in (
        "AWS_ACCESS_KEY_ID",
        "AWS_SECRET_ACCESS_KEY",
        "AWS_REGION",
        "R2_ACCESS_KEY_ID",
        "R2_SECRET_ACCESS_KEY",
        "R2_ENDPOINT",
    ):
        if not os.environ.get(required):
            print(f"ERROR: {required} is not set", file=sys.stderr)
            return 2

    import boto3

    polly = boto3.client(
        "polly",
        region_name=os.environ["AWS_REGION"],
        aws_access_key_id=os.environ["AWS_ACCESS_KEY_ID"],
        aws_secret_access_key=os.environ["AWS_SECRET_ACCESS_KEY"],
    )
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
    print(f"  {len(keys)} objects in bucket")

    expressions = json.loads(
        (ROOT / "data" / "json" / "expressions.json").read_text(encoding="utf-8")
    )

    jobs: list[tuple[str, str]] = []  # (phrase_text, r2_key)
    for e in expressions:
        for p in e.get("phonetics", []):
            url = p.get("audio_url") or ""
            if not url.startswith(PUBLIC_BASE_URL + "/"):
                continue
            key = url[len(PUBLIC_BASE_URL) + 1:]
            if key not in keys:
                jobs.append((e["english"], key))

    print(f"expressions: {len(expressions)}  pending audio: {len(jobs)}", flush=True)
    if not jobs:
        print("DONE: nothing to generate")
        return 0

    failures: list[tuple[str, str]] = []
    lock = threading.Lock()
    done = 0
    start = time.time()

    def process_one(job: tuple[str, str]) -> tuple[str, str | None]:
        phrase, key = job
        try:
            resp = polly.synthesize_speech(
                Text=phrase,
                OutputFormat="mp3",
                VoiceId="Joanna",
                Engine="neural",
                LanguageCode="en-US",
            )
            mp3 = resp["AudioStream"].read()
        except Exception as ex:
            return phrase, f"polly: {ex}"
        try:
            r2.put_object(
                Bucket=R2_BUCKET,
                Key=key,
                Body=mp3,
                ContentType="audio/mpeg",
                CacheControl="public, max-age=31536000, immutable",
            )
        except Exception as ex:
            return phrase, f"r2: {ex}"
        return phrase, None

    # 4 workers: Polly throttled at 8 during the word run.
    with ThreadPoolExecutor(max_workers=4) as ex:
        futures = {ex.submit(process_one, j): j for j in jobs}
        for fut in as_completed(futures):
            phrase, err = fut.result()
            with lock:
                if err:
                    failures.append((phrase, err))
                else:
                    done += 1
                    if done % 25 == 0:
                        print(
                            f"  [{done}/{len(jobs)}] {phrase}  elapsed={time.time()-start:.0f}s",
                            flush=True,
                        )

    print(f"DONE: {done} new expression audio files")
    if failures:
        print(f"FAILURES: {len(failures)}:")
        for phrase, err in failures[:10]:
            print(f"  - {phrase}: {err}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
