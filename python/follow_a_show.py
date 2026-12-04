"""Follow a podcast: run daily (cron), transcribe only episodes you haven't seen yet.

Keeps a small state file (seen.json) with episode identifiers already processed.

    crontab: 0 7 * * * cd /path && APIFY_TOKEN=... python follow_a_show.py https://feeds.example.com/show.rss
"""
import json
import os
import sys

from apify_client import ApifyClient

ACTOR = "michail-data-tools/podcast-audio-transcriber"
STATE = "seen.json"


def main() -> None:
    feed = sys.argv[1]
    seen = set(json.load(open(STATE))) if os.path.exists(STATE) else set()
    client = ApifyClient(os.environ["APIFY_TOKEN"])
    # check the 3 newest episodes; already-seen ones are skipped below
    run = client.actor(ACTOR).call(run_input={"urls": [{"url": feed}], "maxEpisodesPerFeed": 3, "aiAnalysis": "summary"})
    new = 0
    for item in client.dataset(run["defaultDatasetId"]).iterate_items():
        key = str(item.get("url") or item.get("audioUrl") or item.get("title"))
        if key in seen:
            continue
        seen.add(key)
        new += 1
        os.makedirs("follow", exist_ok=True)
        json.dump(item, open(os.path.join("follow", f"{len(seen):04d}.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    json.dump(sorted(seen), open(STATE, "w"))
    print(f"new episodes: {new}")


if __name__ == "__main__":
    main()
