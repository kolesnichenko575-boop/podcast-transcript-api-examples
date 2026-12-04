#!/usr/bin/env bash
# Newest episode of a podcast -> transcript + AI summary, in one HTTP request.
# Usage: APIFY_TOKEN=... ./podcast.sh "https://podcasts.apple.com/us/podcast/the-daily/id1200361736"
set -euo pipefail
URL="${1:-https://podcasts.apple.com/us/podcast/the-daily/id1200361736}"
curl -sS -X POST \
  "https://api.apify.com/v2/acts/michail-data-tools~podcast-audio-transcriber/run-sync-get-dataset-items?token=${APIFY_TOKEN}" \
  -H "Content-Type: application/json" \
  -d "{\"urls\": [{\"url\": \"${URL}\"}], \"maxEpisodesPerFeed\": 1, \"aiAnalysis\": \"summary\"}"
