"""Why did this TikTok go viral? Hook (scored), structure, techniques, script template, titles, hashtags.

Usage:
    pip install apify-client
    export APIFY_TOKEN=your_token
    python tiktok_breakdown.py https://www.tiktok.com/@user/video/123 [more links...]
"""
import json
import os
import sys

from apify_client import ApifyClient

ACTOR = "michail-data-tools/viral-video-breakdown"


def main() -> None:
    links = sys.argv[1:] or ["https://www.tiktok.com/@scout2015/video/6718335390845095173"]
    client = ApifyClient(os.environ["APIFY_TOKEN"])
    run = client.actor(ACTOR).call(run_input={
        "urls": [{"url": u} for u in links],
        "aiAnalysis": "creator_breakdown",
        "aiOutputLanguage": "English",
    })
    for item in client.dataset(run["defaultDatasetId"]).iterate_items():
        print(json.dumps(item, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
