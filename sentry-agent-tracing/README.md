# Sentry Agent Tracing for a podcast agent (no framework)

My **Podcast Pack Agent** turns one podcast episode into a ready-to-post content pack: summary, chapters, takeaways, blog post, LinkedIn post, X thread, Instagram caption, newsletter blurb and verified quotes.

`podcast_agent_traced.py` adds **Sentry Agent Tracing** to the agent without touching its code. It wraps the agent's functions in `gen_ai.*` spans:

| Span | What it covers |
|---|---|
| `gen_ai.invoke_agent` | the whole run |
| `gen_ai.execute_tool` | `fetch_feed`, `transcribe_audio` (Deepgram nova-3), `guess_speaker_names`, `verify_quotes` |
| `gen_ai.chat` | every model attempt: model, input/output tokens, prompt, answer |
| `rate_limit.wait` | every pause the agent takes |
| `agent.context` | `build_context`: transcript chars, prompt chars, `context.coverage` |

## What the traces found

**Round 1 (Dec 11): the agent was asleep.**

| Version | One episode | Why |
|---|---|---|
| before | 4.2–4.5 min | a leftover `time.sleep(65)` after every model call (from a free tier) = 64–76% of the run |
| `FIX=1` | 1.2–1.3 min | sleep only when the gateway really used the free tier |
| `FIX=2` | **39–44 s** | the 3 model calls are independent, so they now run in parallel |

**Round 2 (Dec 14): the model only read a quarter of each episode.** A new `agent.context` span (`build_context`) records `context.coverage`, the share of the transcript that reaches the prompt. A 12,000-character limit was cutting it. Across **95 real episodes** the agent had already processed, the model saw a **median 26%** of the transcript, and 78 of 95 episodes were under half.

![coverage](07-context-coverage.png)

`FIX=3` sends the whole transcript (up to 58K chars), puts it in the `system` block (the only part my gateway marks for prompt caching), runs the summary call first to write the cache, then the blog and social calls in parallel to read it.

Same 9 episodes, `FIX=2` → `FIX=3`, re-run from saved transcripts (`SRC=` mode, no new Deepgram cost):

| Episode | Length | Coverage | Cost | Time |
|---|---|---|---|---|
| DIY Money | 24 min | 0.58 → **1.0** | $0.136 → $0.122 | 53 → 47 s |
| The One Thing | 20 min | 0.61 → **1.0** | $0.120 → $0.093 | 36 → 30 s |
| HBR IdeaCast | 25 min | 0.47 → **1.0** | $0.130 → $0.117 | 40 → 45 s |
| Crime Junkie | 52 min | 0.24 → **1.0** | $0.139 → $0.148 | 34 → 43 s |
| Syntax | 56 min | 0.21 → **1.0** | $0.099 → $0.148 | 22 → 68 s (1 JSON retry) |
| NVIDIA AI Podcast | 25 min | 0.52 → **1.0** | $0.111 → $0.111 | 29 → 36 s |
| Afford Anything | 92 min | 0.15 → 0.70 | $0.117 → $0.150 | 28 → 43 s |
| Between Two Beers | 94 min | 0.10 → 0.50 | $0.116 → $0.136 | 30 → 38 s |
| Cameron Hanes | 131 min | 0.10 → 0.47 | $0.125 → $0.145 | 28 → 39 s |

Average cost $0.121 → $0.130 (+7%) for 1.7–4.8× more of the episode. Without the cache it would be about $0.175: **67% of all input tokens were cache reads.** Median time 30 → 43 s. The same change is now live in the production agent.

Also in Sentry: a dashboard per release (coverage, run time, cost, cached tokens, invented quotes caught; Seer built four of its five widgets from one prompt) and a metric monitor on `avg(context.coverage) < 0.8` with an email alert, which fired on the old release.

![after](10-after-cached-waterfall.jpg)
![dashboard](12-dashboard.jpg)
![monitor](13-coverage-monitor.jpg)

Demo video (2:24, narrated with an AI clone of my own voice, ElevenLabs): [`demo-v3.mp4`](demo-v3.mp4) ([captions](demo-v3.srt)) · previous version read by me (87 s): [`demo.mp4`](demo.mp4) · captions only: [`demo-silent.mp4`](demo-silent.mp4) · first version: [`demo-v1.mp4`](demo-v1.mp4) · Write-up on DEV: [My podcast agent read only 26% of a typical episode. Nothing crashed, and Sentry traces caught it.](https://dev.to/kolesnichenko575boop/my-podcast-agent-slept-through-76-of-every-run-sentry-traces-took-it-from-45-minutes-to-40-5g9l)

![before](03-before-waterfall.jpg)
![parallel](06-parallel-waterfall.jpg)

## Try the bug yourself (1 second, no API keys)

```bash
python repro_context_bug.py
# limit 12,000 chars: prompt 12,018 of 53,140 -> coverage 23%, facts the model can see: 0 of 40
# limit 58,000 chars: prompt 53,140 of 53,140 -> coverage 100%, facts the model can see: 40 of 40
```

A synthetic 40-minute episode where every minute ends with one numbered fact, run through the agent's real `material()` function. With `SENTRY_DSN=...` it also sends both runs as traces (`agent.context` span with `context.coverage`), so you can see the bug in your own Sentry.

## Did the answers get better, not just faster?

Same 9 episodes, one pack before the fix and one after, scored by a deterministic script (no LLM). Full method, per-episode table and honest misses: [quality/](quality/).

| Metric (sum over 9 episodes) | Before (12K chars) | After (full transcript) |
|---|---|---|
| Concrete details (numbers, names) in the pack | 288 | **432** |
| ...found **only** in transcript text the before-agent never received | 5 | **133** |
| Quotes word-for-word in the transcript | 67 / 67 | 68 / 68 |

What did not improve: quotes were already 100% verbatim (the verifier drops bad ones), and spread across the episode stayed the same (the old prompt cut every minute, not the end). Long episodes gain most: Afford Anything (92 min) 2 -> 44 details from unseen text, Crime Junkie 1 -> 30, Cameron Hanes (131 min) 1 -> 15.

## Check my numbers

Everything in the write-up can be recomputed from the published data, no Sentry access needed:

```bash
python recompute.py
```

- `data/coverage_95.csv`: the 95 real episodes (length, transcript size, coverage at the old 12K and new 58K limit).
- `data/runs_9x2.csv`: the same 9 episodes on both releases, copied from the root span of each Sentry trace (trace id prefix, tokens, cache reads/writes, billed cost, run time, retries).

## Run

```bash
pip install "sentry-sdk>=2.40,<3"
SENTRY_DSN=... python podcast_agent_traced.py <rss_feed> 0 en          # before
SENTRY_DSN=... FIX=1 python podcast_agent_traced.py <rss_feed> 0 en    # no needless sleep
SENTRY_DSN=... FIX=2 python podcast_agent_traced.py <rss_feed> 0 en    # + parallel model calls
SENTRY_DSN=... FIX=3 python podcast_agent_traced.py <rss_feed> 0 en    # whole transcript, cached, A then B||C
SENTRY_DSN=... FIX=3 SRC=saved_pack.json python podcast_agent_traced.py  # re-run a saved episode
```

The agent itself (`dfy.py`) is the private core of my podcast service. The wrapper shows the whole tracing approach, and it works the same for any plain-Python agent: patch the agent's functions and leave its code alone.

Gotcha: if traces never arrive from a server, run with `debug=True`. Mine got `403` from Sentry ingest over IPv6, so the script forces IPv4.

Gotcha 2: `before_send_transaction` cleans spans, but warning events carry HTTP breadcrumbs too. Scrub those with `before_breadcrumb`, or private URLs end up in Issues.
