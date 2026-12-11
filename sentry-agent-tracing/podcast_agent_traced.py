"""Sentry Agent Tracing for a framework-less Python agent.

`podcast_agent_traced.py` wraps my podcast "content pack" agent (dfy.py, not public:
RSS -> audio -> Deepgram transcript -> 3 LLM calls -> quote check -> HTML pack)
without changing a line of it. It monkey-patches the agent's functions with Sentry
`gen_ai.*` spans:

  gen_ai.invoke_agent   whole run (transaction)
  gen_ai.execute_tool   fetch_feed, transcribe_audio, guess_speaker_names, verify_quotes
  gen_ai.chat           one span per model attempt (model, tokens, prompt, output)
  rate_limit.wait       every pause the agent takes

Usage:
  SENTRY_DSN=... python podcast_agent_traced.py <rss_feed> [episode_index] [lang]
  FIX=1  -> no 65 s sleep after paid-model calls (the bug the traces found)
  FIX=2  -> FIX=1 + the three independent model calls run in parallel
"""
import json, os, sys, time, functools, socket, re

# Fix 0: Sentry ingest refused this VPS over IPv6 (403), IPv4 works -> resolve IPv4 only.
_gai = socket.getaddrinfo
socket.getaddrinfo = lambda *a, **k: [r for r in _gai(*a, **k) if r[0] == socket.AF_INET] or _gai(*a, **k)

import sentry_sdk
import dfy  # the agent itself

AGENT = "Podcast Pack Agent"
MODE = os.environ.get("FIX", "")
FIX = MODE in ("1", "2")
STATS = {"llm_calls": 0, "in_tok": 0, "out_tok": 0, "retries": 0, "wait_s": 0}

GATEWAY = re.escape(dfy.LLM["url"].split("/webhook")[0])  # private LLM gateway host

def _scrub(s):
    s = re.sub(GATEWAY + r"[^\s\"']*", "https://<llm-gateway>", s)
    return re.sub(r"(api\.deepgram\.com/v1/listen)\?[^\s\"']*", r"\1?<params>", s)

def scrub_tx(event, hint):
    # never send the gateway URL or Deepgram query to Sentry
    for sp in event.get("spans") or []:
        if sp.get("description"):
            sp["description"] = _scrub(sp["description"])
        for k, v in list((sp.get("data") or {}).items()):
            if isinstance(v, str):
                sp["data"][k] = _scrub(v)
    return event

sentry_sdk.init(dsn=os.environ["SENTRY_DSN"], traces_sample_rate=1.0, send_default_pii=True,
                environment="contest", before_send_transaction=scrub_tx,
                release="dfy@2026.12.11" + {"1": "-fix", "2": "-parallel"}.get(MODE, ""))

def sd(span, k, v):
    try:
        span.set_data(k, v)
    except Exception:
        pass

def short(x, n=1500):
    s = x if isinstance(x, str) else json.dumps(x, ensure_ascii=False, default=str)
    return s[:n]

# ---------- tools ----------
def tool(name, desc, argf=lambda *a, **k: {}, resf=lambda r: r):
    def deco(fn):
        @functools.wraps(fn)
        def w(*a, **k):
            with sentry_sdk.start_span(op="gen_ai.execute_tool", name=f"execute_tool {name}") as sp:
                for kk, vv in {"gen_ai.operation.name": "execute_tool", "gen_ai.agent.name": AGENT,
                               "gen_ai.tool.name": name, "gen_ai.tool.description": desc,
                               "gen_ai.tool.call.arguments": short(argf(*a, **k))}.items():
                    sd(sp, kk, vv)
                try:
                    r = fn(*a, **k)
                    sd(sp, "gen_ai.tool.call.result", short(resf(r)))
                    return r
                except Exception as e:
                    sp.set_status("internal_error"); sd(sp, "error.type", type(e).__name__)
                    raise
        return w
    return deco

def rate_wait(s):
    with sentry_sdk.start_span(op="rate_limit.wait", name=f"wait {s}s (free-tier TPM limit)"):
        time.sleep(s)
    STATS["wait_s"] += s

# ---------- model calls: same logic as dfy.llm, one gen_ai.chat span per attempt ----------
def traced_llm(system, user, max_tokens=3500, need=()):
    body = {"user": system + "\n\n" + user, "who": "dfy", "json": True, "tier": "smart", "max_tokens": max_tokens + 5000}
    step = need[0] if need else "?"
    for attempt in range(3):
        with sentry_sdk.start_span(op="gen_ai.chat", name=f"chat {body['tier']} ({step})") as sp:
            for kk, vv in {"gen_ai.operation.name": "chat", "gen_ai.agent.name": AGENT,
                           "gen_ai.request.model": body["tier"], "gen_ai.provider.name": "gateway",
                           "gen_ai.request.max_tokens": body["max_tokens"], "gen_ai.system_instructions": short(system, 800),
                           "gen_ai.input.messages": json.dumps([{"role": "user", "parts": [{"type": "text", "content": user[:1500]}]}]),
                           "attempt": attempt, "need": ",".join(need)}.items():
                sd(sp, kk, vv)
            STATS["llm_calls"] += 1
            try:
                req = dfy.urllib.request.Request(dfy.LLM["url"], json.dumps(body).encode(),
                                                 {"Content-Type": "application/json", "X-Sig-Key": dfy.LLM["key"]})
                r = json.loads(dfy.urllib.request.urlopen(req, timeout=300).read() or b"{}")
                t = re.sub(r"^```(json)?|```$", "", (r.get("text") or "").strip()).strip()
                u = r.get("usage") or {}          # the gateway reports provider, model and tokens
                sd(sp, "gen_ai.response.model", str(u.get("model")))
                sd(sp, "gen_ai.provider.name", str(u.get("provider") or "gateway"))
                if u.get("in_tok") is not None:
                    sd(sp, "gen_ai.usage.input_tokens", int(u["in_tok"])); STATS["in_tok"] += int(u["in_tok"])
                if u.get("out_tok") is not None:
                    sd(sp, "gen_ai.usage.output_tokens", int(u["out_tok"])); STATS["out_tok"] += int(u["out_tok"])
                sd(sp, "gen_ai.output.messages", json.dumps([{"role": "assistant", "parts": [{"type": "text", "content": t[:1500]}]}]))
                if r.get("ok") and t:
                    try:
                        j = json.loads(t[t.find("{"):t.rfind("}") + 1])
                    except Exception:
                        sp.set_status("internal_error"); sd(sp, "error.type", "BadJSON")
                        sentry_sdk.capture_message(f"LLM returned broken JSON ({step}), attempt {attempt}", level="warning")
                        raise
                    miss = [k for k in need if not j.get(k)]
                    if not miss:
                        # THE BUG: a fixed 65 s pause left over from a free tier (~8K tokens/min).
                        # FIX: only pause when the gateway really used the free tier.
                        if not (FIX and str(u.get("provider")) == "anthropic"):
                            rate_wait(65)
                        return j
                    sp.set_status("failed_precondition"); sd(sp, "missing_keys", ",".join(miss))
                    sentry_sdk.capture_message(f"LLM answer missing {miss} ({step})", level="warning")
                    STATS["retries"] += 1
                    continue
                sp.set_status("internal_error"); sd(sp, "gateway_error", short(r.get("error"), 300))
            except Exception as e:
                sp.set_status("internal_error"); sd(sp, "error.type", type(e).__name__)
        STATS["retries"] += 1
        rate_wait(20 * (attempt + 1))
        body["tier"] = "fast" if attempt == 1 else "smart"
    return {}

# ---------- quote guard with its own metrics ----------
_orig_rq = dfy.real_quotes
def verify_quotes(quotes, cues, names=None):
    r = _orig_rq(quotes, cues, names)
    dropped = len(quotes or []) - len(r)
    sp = sentry_sdk.get_current_span()
    if sp:
        sd(sp, "quotes.from_ai", len(quotes or [])); sd(sp, "quotes.kept", len(r)); sd(sp, "quotes.dropped", dropped)
    if dropped:
        sentry_sdk.capture_message(f"verify_quotes: {dropped} of {len(quotes or [])} AI quotes not in transcript", level="warning")
    return r

dfy.episodes = tool("fetch_feed", "Read podcast RSS feed, list episodes",
                    lambda feed: {"feed": feed}, lambda r: {"show": r[0], "episodes": len(r[1])})(dfy.episodes)
dfy.transcribe = tool("transcribe_audio", "Download episode audio, Deepgram nova-3 with diarization",
                      lambda url, terms, lang="en": {"url": url[:120], "keyterms": len(terms), "lang": lang},
                      lambda r: {"cues": len(r[0]), "duration_s": r[1]})(dfy.transcribe)
dfy.guess_names = tool("guess_speaker_names", "Map diarized speakers to people names",
                       lambda cues, people, hint="": {"people": list(people)}, lambda r: r)(dfy.guess_names)
dfy.real_quotes = tool("verify_quotes", "Keep only quotes that exist word-for-word in the transcript",
                       lambda q, c, n=None: {"quotes": len(q or []), "cues": len(c)},
                       lambda r: {"kept": len(r)})(verify_quotes)
dfy.llm = traced_llm

# ---------- FIX=2: the three model calls are independent -> run them in parallel ----------
# the same three prompts dfy.package uses, one after another
PROMPTS = [
    ("\n\nReturn JSON: {summary, titles, takeaways, chapters, seo_keywords} ...", 2000, ("summary", "chapters", "takeaways")),
    ("\n\nReturn JSON: {blog: {title, meta, sections}} ... 800-1000 words ...", 3000, ("blog",)),
    ("\n\nReturn JSON: {linkedin, x_thread, instagram, newsletter, quotes} ...", 2500, ("linkedin", "x_thread", "quotes")),
]  # shortened here; full prompt texts live in dfy.py

def parallel_package(show, ep, mat, plan, lang="en"):
    """Same calls as dfy.package, started at once in threads.
    sentry_sdk's threading integration keeps every span under the same agent run."""
    from concurrent.futures import ThreadPoolExecutor
    head = (f"LANGUAGE: write EVERY text value in {dfy.LANGS.get(lang, lang)} (the language of the episode), "
            f"including titles and chapter names.\nShow: {show}\nEpisode: {ep['title']}\n"
            f"Timeline (timestamps, speaker: words):\n{mat}")
    jobs = PROMPTS if plan == "full" else PROMPTS[:1]
    with ThreadPoolExecutor(len(jobs)) as ex:
        res = list(ex.map(lambda j: traced_llm(dfy.SYS, head + j[0], j[1], j[2]), jobs))
    if plan != "full":
        return res[0], {}
    b = res[1]; b.update(res[2])
    return res[0], b

if MODE == "2":
    dfy.package = parallel_package

if __name__ == "__main__":
    feed = sys.argv[1]
    ep_index = int(sys.argv[2]) if len(sys.argv) > 2 else 0
    lang = sys.argv[3] if len(sys.argv) > 3 else "en"
    t0 = time.time()
    with sentry_sdk.start_transaction(op="gen_ai.invoke_agent", name=f"invoke_agent {AGENT}") as tr:
        sd(tr, "gen_ai.operation.name", "invoke_agent"); sd(tr, "gen_ai.agent.name", AGENT)
        sd(tr, "gen_ai.input.messages", json.dumps([{"role": "user", "parts": [{"type": "text", "content": f"Build content pack for {feed} ep {ep_index}"}]}]))
        try:
            path = dfy.make(feed, {}, [], {}, "Prepared by MD Data Tools", "full", ep_index, lang=lang)
            sd(tr, "gen_ai.output.messages", json.dumps([{"role": "assistant", "parts": [{"type": "text", "content": path}]}]))
        except Exception as e:
            sentry_sdk.capture_exception(e); tr.set_status("internal_error"); path = None
        for k, v in STATS.items():
            sd(tr, "stats." + k, v)
        sd(tr, "stats.total_s", round(time.time() - t0))
    sentry_sdk.flush(30)
    print(json.dumps({"path": path, **STATS, "total_s": round(time.time() - t0)}))
