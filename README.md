# Podcast → transcript, SRT and AI summary — API examples

> **All 6 MD Data Tools in one place:** podcast & TikTok transcripts, viral video breakdown, PDF/OCR to Markdown, company job feeds - [apify.com/michail-data-tools](https://apify.com/michail-data-tools?utm_source=github). Pay per result, failed items are never charged.

Ready-to-run examples for turning **a podcast RSS feed, an Apple Podcasts link or any MP3/MP4 URL** into:

- a clean transcript with timestamps (Whisper large-v3, 99 languages, auto-detected)
- **SRT / VTT** subtitles
- optional **AI summary, key points and chapters**
- optional translation to English

All examples call the hosted tool **[Podcast Transcriber on Apify](https://apify.com/michail-data-tools/podcast-audio-transcriber)** — no GPU, no ffmpeg, no queue to run yourself.

There is also an example for **[Viral Video Breakdown AI](https://apify.com/michail-data-tools/viral-video-breakdown)**: paste a TikTok / X video link and get the hook (first 3 seconds, scored), structure, techniques, a reusable script template, titles, hashtags and the transcript.

## Quick start

1. Create a free Apify account and copy your API token (Console → Settings → API & Integrations).
2. Pick an example:

| File | What it does |
|---|---|
| [`curl/podcast.sh`](curl/podcast.sh) | One HTTP request: newest episode of a show → transcript + summary (JSON) |
| [`python/podcast_to_srt.py`](python/podcast_to_srt.py) | Newest N episodes of a feed → `.txt` + `.srt` files on disk |
| [`python/follow_a_show.py`](python/follow_a_show.py) | Run it daily (cron) — transcribes only episodes you haven't seen yet |
| [`node/podcast.mjs`](node/podcast.mjs) | Same in Node.js |
| [`python/tiktok_breakdown.py`](python/tiktok_breakdown.py) | Why did this TikTok go viral? Hook, structure, script template |
| [`sentry-agent-tracing/`](sentry-agent-tracing/) | Sentry Agent Tracing for the podcast content-pack agent: before/after traces, 4.5 min → 40 s |
| [`presage-steadytake/`](presage-steadytake/) | SteadyTake: a take coach for podcasters on Presage SmartSpectra (talking, breathing, pulse live; Audacity markers) |

```bash
export APIFY_TOKEN=your_token
pip install apify-client
python python/podcast_to_srt.py "https://podcasts.apple.com/us/podcast/the-daily/id1200361736" 2
```

## Input you can pass

| Field | Example | Notes |
|---|---|---|
| `urls` | `[{"url": "https://feeds.example.com/show.rss"}]` | RSS/Atom feed, Apple Podcasts show/episode, direct audio/video file, public media page |
| `maxEpisodesPerFeed` | `3` | Newest episodes per feed |
| `aiAnalysis` | `"none"`, `"summary"`, `"creator_breakdown"` | AI layer on top of the transcript |
| `aiOutputLanguage` | `"English"` | Language of the AI analysis |
| `language` | `"en"` | Spoken language (empty = auto-detect) |
| `translateToEnglish` | `true` | English translation instead of the original |

The full, always-current input schema is on the [tool page](https://apify.com/michail-data-tools/podcast-audio-transcriber/input-schema).

## Price

Pay per use, no subscription: **$0.008 per transcribed audio minute** on the free Apify plan (cheaper on paid plans); the AI summary is $0.01 per episode. A one-hour episode ≈ $0.48. Failed items are never charged.

## Use cases

- read a podcast instead of listening to it
- SRT subtitles for clips and Shorts
- episode transcripts for your own search / RAG
- follow competitors' shows every week (see `follow_a_show.py`)

Issues and ideas welcome — open an issue here.
