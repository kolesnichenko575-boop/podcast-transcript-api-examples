"""Recompute every number in the DEV write-up from the published data (stdlib only).

  python recompute.py

data/coverage_95.csv  95 real episodes the agent had processed. Coverage = share of the
                      timestamped transcript that fits into the prompt: at the old
                      12,000-char limit and at the new 58,000-char limit (computed
                      from transcript length, same formula as the build_context span).
data/runs_9x2.csv     the same 9 episodes run on both releases, numbers copied from the
                      root gen_ai.invoke_agent span of each Sentry trace (trace id prefix
                      included). Cost is what my LLM gateway billed, not Sentry's estimate.
"""
import csv, statistics as st, os
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data")

cov = list(csv.DictReader(open(os.path.join(D, "coverage_95.csv"))))
b = [float(r["coverage_at_12000"]) for r in cov]
a = [float(r["coverage_at_58000"]) for r in cov]
print(f"episodes: {len(cov)}")
print(f"12K limit: median coverage {st.median(b):.1%}, under half {sum(x < .5 for x in b)}, min {min(b):.1%}")
print(f"58K limit: median coverage {st.median(a):.0%}, complete {sum(x >= 1 for x in a)}, min {min(a):.1%}")

runs = list(csv.DictReader(open(os.path.join(D, "runs_9x2.csv"))))
old = [r for r in runs if r["release"].endswith("parallel")]
new = [r for r in runs if r["release"].endswith("cache")]
f = lambda rs, k: [float(r[k]) for r in rs]
print(f"\nruns: {len(old)} old + {len(new)} new, same episodes")
print(f"coverage: {min(f(old,'coverage')):.0%}-{max(f(old,'coverage')):.0%} -> {min(f(new,'coverage')):.0%}-{max(f(new,'coverage')):.0%}")
print(f"billed cost per episode: ${st.mean(f(old,'billed_usd')):.3f} -> ${st.mean(f(new,'billed_usd')):.3f} "
      f"({st.mean(f(new,'billed_usd'))/st.mean(f(old,'billed_usd'))-1:+.0%})")
print(f"cache reads: {sum(f(new,'cache_read_tokens')):,.0f} of {sum(f(new,'input_tokens')):,.0f} input tokens "
      f"({sum(f(new,'cache_read_tokens'))/sum(f(new,'input_tokens')):.0%})")
print(f"run time median: {st.median(f(old,'run_seconds')):.0f} s -> {st.median(f(new,'run_seconds')):.0f} s")
print(f"retries: {sum(f(old,'retries')):.0f} -> {sum(f(new,'retries')):.0f}")

# What the new release would cost without the cache, at Anthropic list ratios:
# cache write = 1.25x input price, cache read = 0.1x input price. INPUT = $ per 1M input tokens.
for INPUT in (2.0,):
    extra = [(float(r["cache_read_tokens"]) * (1 - 0.1) - float(r["cache_write_tokens"]) * 0.25) * INPUT / 1e6 for r in new]
    print(f"without the cache (input ${INPUT}/M): ~${st.mean(f(new,'billed_usd')) + st.mean(extra):.3f} per episode")
