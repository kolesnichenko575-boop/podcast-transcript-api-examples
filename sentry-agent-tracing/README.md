# Sentry Agent Tracing for a podcast agent (no framework)

My **Podcast Pack Agent** turns one podcast episode into a ready-to-post content pack: summary, chapters, takeaways, blog post, LinkedIn post, X thread, Instagram caption, newsletter blurb and verified quotes.

`podcast_agent_traced.py` adds **Sentry Agent Tracing** to the agent without touching its code. It wraps the agent's functions in `gen_ai.*` spans:

| Span | What it covers |
|---|---|
| `gen_ai.invoke_agent` | the whole run |
| `gen_ai.execute_tool` | `fetch_feed`, `transcribe_audio` (Deepgram nova-3), `guess_speaker_names`, `verify_quotes` |
| `gen_ai.chat` | every model attempt: model, input/output tokens, prompt, answer |
| `rate_limit.wait` | every pause the agent takes |

## What the traces found

| Version | One episode | Why |
|---|---|---|
| before | 4.2–4.5 min | a leftover `time.sleep(65)` after every model call (from a free tier) = 64–76% of the run |
| `FIX=1` | 1.2–1.3 min | sleep only when the gateway really used the free tier |
| `FIX=2` | **39–44 s** | the 3 model calls are independent, so they now run in parallel |

Same tokens (~21–23K) and the same cost (~$0.13 per episode) in every version.

Demo video: [`demo.mp4`](demo.mp4) · Write-up on DEV: [My podcast agent slept through 76% of every run](https://dev.to/kolesnichenko575boop/my-podcast-agent-slept-through-76-of-every-run-sentry-traces-took-it-from-45-minutes-to-40-5g9l)

![before](03-before-waterfall.jpg)
![parallel](06-parallel-waterfall.jpg)

## Run

```bash
pip install "sentry-sdk>=2.40,<3"
SENTRY_DSN=... python podcast_agent_traced.py <rss_feed> 0 en          # before
SENTRY_DSN=... FIX=1 python podcast_agent_traced.py <rss_feed> 0 en    # no needless sleep
SENTRY_DSN=... FIX=2 python podcast_agent_traced.py <rss_feed> 0 en    # + parallel model calls
```

The agent itself (`dfy.py`) is the private core of my podcast service. The wrapper shows the whole tracing approach, and it works the same for any plain-Python agent: patch the agent's functions and leave its code alone.

Gotcha: if traces never arrive from a server, run with `debug=True`. Mine got `403` from Sentry ingest over IPv6, so the script forces IPv4.
