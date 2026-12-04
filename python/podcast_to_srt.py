"""Newest N episodes of a podcast -> .json, .txt and .srt files on disk.

Usage:
    pip install apify-client
    export APIFY_TOKEN=your_token
    python podcast_to_srt.py <rss feed | Apple Podcasts link | audio URL> [episodes]
"""
import json
import os
import re
import sys

from apify_client import ApifyClient

ACTOR = "michail-data-tools/podcast-audio-transcriber"


def safe(name: str) -> str:
    return re.sub(r"[^\w\- ]+", "", name)[:80].strip() or "episode"


def first_text(item: dict, keys) -> str:
    """The tool's output fields are documented on its Apify page; pick the first one present."""
    for k in keys:
        v = item.get(k)
        if isinstance(v, str) and v.strip():
            return v
    return ""


def main() -> None:
    url = sys.argv[1] if len(sys.argv) > 1 else "https://podcasts.apple.com/us/podcast/the-daily/id1200361736"
    episodes = int(sys.argv[2]) if len(sys.argv) > 2 else 1
    client = ApifyClient(os.environ["APIFY_TOKEN"])
    run = client.actor(ACTOR).call(run_input={
        "urls": [{"url": url}],
        "maxEpisodesPerFeed": episodes,
        "aiAnalysis": "summary",
    })
    os.makedirs("out", exist_ok=True)
    for i, item in enumerate(client.dataset(run["defaultDatasetId"]).iterate_items(), 1):
        base = os.path.join("out", f"{i:02d} {safe(first_text(item, ['title', 'episodeTitle', 'name']))}")
        json.dump(item, open(base + ".json", "w", encoding="utf-8"), ensure_ascii=False, indent=2)
        text = first_text(item, ["text", "transcript"])
        srt = first_text(item, ["srt"])
        if text:
            open(base + ".txt", "w", encoding="utf-8").write(text)
        if srt:
            open(base + ".srt", "w", encoding="utf-8").write(srt)
        print("saved", base)


if __name__ == "__main__":
    main()
