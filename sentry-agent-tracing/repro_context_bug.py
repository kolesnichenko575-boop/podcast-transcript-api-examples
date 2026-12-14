"""Reproduce the context-coverage bug from the write-up in 1 second, no API keys.

  python repro_context_bug.py                 # prints the result
  SENTRY_DSN=... python repro_context_bug.py  # also sends two traces you can open in Sentry

It builds a synthetic 40-minute, two-speaker transcript in which every minute ends with
one numbered fact ("FACT 37"), then runs the agent's real `material()` function (copied
from dfy.py, unchanged) at the old 12,000-char limit and the new 58,000-char limit.

Each run is one `gen_ai.invoke_agent` trace with an `agent.context` span carrying
context.coverage, and a `gen_ai.chat` span with the prompt the model would get
(no model is called; input tokens are estimated as chars / 4).
"""
import os, random

AI_CHARS = 12000

def ts(s):
    s = int(s); return f"{s // 3600}:{s % 3600 // 60:02d}:{s % 60:02d}" if s >= 3600 else f"{s // 60}:{s % 60:02d}"

def material(paras, names):          # copied from dfy.py
    blocks, cur, start = [], [], 0
    for p in paras:
        if p["start"] - start >= 60 and cur:
            blocks.append((start, cur)); cur, start = [], p["start"]
        cur.append(f"{names.get(p['spk'], 'Speaker ' + str(p['spk']))}: {p['text']}")
    if cur:
        blocks.append((start, cur))
    full = [f"[{ts(s)}] " + " ".join(t) for s, t in blocks]
    total = sum(len(b) for b in full)
    if total <= AI_CHARS:
        return "\n".join(full)
    k = AI_CHARS / total
    return "\n".join(b[:max(120, int(len(b) * k))] for b in full)

def episode(minutes=40, seed=7):
    rnd, words = random.Random(seed), "we talked about the plan the money the risk what worked what did not and why it matters".split()
    paras = []
    for m in range(minutes):
        for i in range(3):
            text = " ".join(rnd.choice(words) for _ in range(85)).capitalize() + "."
            if i == 2:
                text += f" FACT {m + 1}: the one thing worth quoting from minute {m + 1}."
            paras.append({"start": m * 60 + i * 20, "spk": i % 2, "text": text})
    return paras

def run(limit, sentry_sdk=None):
    global AI_CHARS
    paras, names = episode(), {0: "Host", 1: "Guest"}
    AI_CHARS = 10 ** 9; full = material(paras, names)
    AI_CHARS = limit;   prompt = material(paras, names)
    cov = round(min(1.0, limit / len(full)), 3)
    facts = sum(f"FACT {i}:" in prompt for i in range(1, 41))
    if sentry_sdk:
        with sentry_sdk.start_transaction(op="gen_ai.invoke_agent", name="invoke_agent Podcast Pack Agent (repro)") as tr:
            tr.set_data("gen_ai.agent.name", "Podcast Pack Agent")
            with sentry_sdk.start_span(op="agent.context", name="build_context (transcript -> prompt)") as sp:
                for k, v in {"context.transcript_chars": len(full), "context.prompt_chars": len(prompt),
                             "context.limit_chars": limit, "context.coverage": cov, "context.facts_visible": facts}.items():
                    sp.set_data(k, v)
            with sentry_sdk.start_span(op="gen_ai.chat", name="chat (summary) - not called, prompt only") as sp:
                sp.set_data("gen_ai.operation.name", "chat")
                sp.set_data("gen_ai.usage.input_tokens", len(prompt) // 4)
                sp.set_data("gen_ai.input.messages", prompt[:1500])
    return len(full), len(prompt), cov, facts

if __name__ == "__main__":
    sdk = None
    if os.environ.get("SENTRY_DSN"):
        import sentry_sdk as sdk
        sdk.init(dsn=os.environ["SENTRY_DSN"], traces_sample_rate=1.0, environment="repro")
    for limit in (12000, 58000):
        full, prompt, cov, facts = run(limit, sdk)
        print(f"limit {limit:>6,} chars: prompt {prompt:>6,} of {full:,} -> coverage {cov:.0%}, facts the model can see: {facts} of 40")
    if sdk:
        sdk.flush(10); print("sent 2 traces: search span.op:agent.context in Sentry Explore")
