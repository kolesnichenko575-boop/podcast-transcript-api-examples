#!/usr/bin/env python3
"""Deterministic quality check of podcast packs (no LLM, no network, stdlib only).

For each pack (.json written by dfy.py: cues[] with times + a{} + b{}):
 (a) coverage: the episode is cut into 10 equal time parts. Every sentence of the
     written content (summary, takeaways, blog, newsletter, LinkedIn, X thread,
     Instagram, quotes) is placed at the transcript window (120 words) that shares
     the most rare words with it (IDF-weighted; needs >=3 shared rare words and
     >=40% of the sentence's rare words). coverage = parts with >=1 placed sentence.
 (b) quotes: normalized (lowercase, punctuation stripped) quote text is searched
     in the normalized transcript. exact = found as-is; near = >=90% of the quote's
     words found in order in one place; else not found. For found quotes we also
     check the timestamp the pack shows (+-60 s of where the words really are).
 Control: each pack is also scored against ANOTHER episode's transcript; the share
     of sentences that still get "placed" there is the false-match rate of (a).
Run on the server from any folder (it imports ~/dfy/dfy.py for the exact prompt builder).
Usage: quality_eval.py pairs.tsv out.csv   (pairs.tsv: episode<TAB>variant<TAB>pack.json)
"""
import sys, re, csv, json, math, difflib
from collections import Counter

PARTS, WIN, STEP, MIN_KEYS, MIN_FRAC, TOL_S = 10, 120, 40, 3, 0.4, 60
STOP = set("""a about above after again against all also am an and any are as at be because been
before being below between both but by can could did do does doing down during each few for from
further had has have having he her here hers herself him himself his how i if in into is it its itself
just like me more most my myself no nor not now of off on once only or other our ours out over own
really same she should so some such than that the their theirs them then there these they this those
through to too under until up very was we were what when where which while who whom why will with would
you your yours yourself going know think yeah right thing things people actually gonna want kind sort
said says well okay episode podcast host guest show listen""".split())

def words(t):
    return re.findall(r"[a-z0-9']+", t.lower().replace("\u2019", "'"))

def key(w):
    return len(w) > 3 and w not in STOP

def transcript(d):
    tw, tt = [], []
    for c in d["cues"]:
        ws = words(c["text"])
        dur = max(0.0, c["end"] - c["start"])
        for i, w in enumerate(ws):
            tw.append(w)
            tt.append(c["start"] + dur * i / max(1, len(ws)))
    return tw, tt

def texts(d):
    a, b = d.get("a", {}), d.get("b", {})
    out = [("summary", a.get("summary", ""))]
    out += [("takeaway", t) for t in a.get("takeaways", [])]
    blog = b.get("blog") or {}
    out += [("blog", p) for s in blog.get("sections", []) for p in s.get("paragraphs", [])]
    for k in ("newsletter", "linkedin", "instagram"):
        out.append((k, b.get(k) or ""))
    out += [("x_thread", t) for t in b.get("x_thread", [])]
    out += [("quote", q.get("text", "")) for q in b.get("quotes", [])]
    sents = []
    for kind, t in out:
        for line in str(t).splitlines():
            for s in re.split(r"(?<=[.!?])\s+", line.strip(" \t-*#>\u2022")):
                if len(words(s)) >= 5:
                    sents.append((kind, s))
    return sents

class Index:
    def __init__(self, tw, tt, duration):
        self.tw, self.tt, self.dur = tw, tt, duration
        n = len(tw)
        self.starts = list(range(0, max(1, n - WIN + 1), STEP)) or [0]
        self.wins = [set(w for w in tw[s:s + WIN] if key(w)) for s in self.starts]
        df = Counter(w for ws in self.wins for w in ws)
        nw = len(self.wins)
        self.idf = {w: math.log((nw + 1) / (c + 0.5)) for w, c in df.items()}
    def locate(self, text):
        keys = set(w for w in words(text) if key(w) and w in self.idf)
        if len(keys) < MIN_KEYS:
            return None
        best, bi = 0.0, None
        for i, ws in enumerate(self.wins):
            hit = keys & ws
            if len(hit) < MIN_KEYS or len(hit) < MIN_FRAC * len(keys):
                continue
            sc = sum(self.idf[w] for w in hit)
            if sc > best:
                best, bi = sc, i
        if bi is None:
            return None
        mid = min(len(self.tt) - 1, self.starts[bi] + WIN // 2)
        return self.tt[mid]
    def part(self, t):
        return min(PARTS - 1, int(PARTS * t / self.dur))

def find_quote(tw, tt, q):
    qw = words(q)
    L = len(qw)
    if L == 0:
        return "none", 0.0, None
    s = " " + " ".join(tw) + " "
    j = s.find(" " + " ".join(qw) + " ")
    if j >= 0:
        return "exact", 1.0, tt[s[:j + 1].count(" ")]
    sm = difflib.SequenceMatcher(autojunk=False)
    sm.set_seq2(qw)
    qs = set(qw)
    best, bt = 0.0, None
    for i in range(0, len(tw), max(1, L // 4)):
        win = tw[max(0, i - L):i + L]
        if not qs & set(win):
            continue
        sm.set_seq1(win)
        m = sum(b.size for b in sm.get_matching_blocks()) / L
        if m > best:
            best, bt = m, tt[max(0, i - L)]
    return ("near" if best >= 0.9 else "not_found"), best, bt

AI_CHARS_BEFORE = 12000   # dfy.py value before the fix (FIX=2 run)

def _num(t):
    return t.strip("$%").replace(",", "")

def visible_words(d, limit=AI_CHARS_BEFORE):
    """Exact re-play of the production prompt builder: dfy.paragraphs() + dfy.material()
    with AI_CHARS=12000 (the value before the fix). Speaker names are left as
    'Speaker N' (a few characters of difference). Returns words the before-agent saw."""
    import os
    sys.path.insert(0, os.path.expanduser("~/dfy"))
    import dfy
    paras = dfy.paragraphs([dict(c) for c in d["cues"]])
    keep = dfy.AI_CHARS
    dfy.AI_CHARS = 10 ** 9
    full = dfy.material(paras, {})
    dfy.AI_CHARS = limit
    m = dfy.material(paras, {})
    dfy.AI_CHARS = keep
    vis = set(words(m)) | set(_num(w) for w in re.findall(r"[0-9][0-9,.%$]*", m))
    return vis, round(min(1.0, len(m) / max(1, len(full))), 3)

def specifics(d):
    """Concrete details in the pack: numbers and capitalised names (not first word of a sentence)."""
    out = set()
    for _, s in texts(d):
        s = re.sub(r"#\w+", " ", s).replace("-", " ")   # hashtags are not facts; split hyphenated words
        toks = re.findall(r"[A-Za-z0-9][A-Za-z0-9'\u2019.,%$]*", s)
        for i, tok in enumerate(toks):
            t = tok.strip(".,'\u2019-").lower().replace("\u2019", "'")
            if t.endswith("'s"):
                t = t[:-2]
            if not t:
                continue
            if any(ch.isdigit() for ch in t):
                out.add(t.replace(",", ""))
            elif i > 0 and tok[0].isupper() and len(t) > 2 and t not in STOP:
                out.add(t)
    return out

def grounding(d):
    tw, _ = transcript(d)
    tset = set(tw) | set(w.replace(",", "") for w in re.findall(r"[0-9][0-9,.%$]*", " ".join(c["text"] for c in d["cues"])))
    ep = d.get("episode") or {}
    meta = set(words(" ".join([str(d.get("show", "")), str(ep.get("title", "")), str(ep.get("desc", ""))])))
    vis, k = visible_words(d)
    sp = specifics(d)
    in_t = {t for t in sp if t in tset or _num(t) in tset}
    in_m = {t for t in sp - in_t if t in meta or _num(t) in meta}
    hidden = {t for t in in_t if t not in vis and _num(t) not in vis and t not in meta and _num(t) not in meta}
    return {
        "before_visible_share": k,
        "specifics": len(sp),
        "specifics_in_transcript": len(in_t),
        "specifics_only_in_title_desc": len(in_m),
        "specifics_ungrounded": len(sp) - len(in_t) - len(in_m),
        "grounded_pct": round(100 * (len(in_t) + len(in_m)) / max(1, len(sp))),
        "specifics_from_text_before_agent_never_saw": len(hidden),
        "hidden_examples": ", ".join(sorted(hidden)[:12]),
        "ungrounded_examples": ", ".join(sorted(sp - in_t - in_m)[:12]),
    }

def tsec(s):
    p = [float(x) for x in str(s).split(":")]
    return sum(v * 60 ** i for i, v in enumerate(reversed(p)))

def score(d, other=None):
    tw, tt = transcript(d)
    dur = float(d.get("duration") or (tt[-1] if tt else 1))
    idx = Index(tw, tt, dur)
    sents = texts(d)
    parts, placed = Counter(), 0
    for kind, s in sents:
        t = idx.locate(s)
        if t is not None:
            placed += 1
            parts[idx.part(t)] += 1
    qs = (d.get("b") or {}).get("quotes", [])
    res = Counter()
    bad, time_ok, time_n = [], 0, 0
    for q in qs:
        kind, m, t = find_quote(tw, tt, q.get("text", ""))
        res[kind] += 1
        if kind == "not_found":
            bad.append(f"{m:.2f}:{q.get('text','')[:80]}")
        elif q.get("time"):
            time_n += 1
            time_ok += abs(tsec(q["time"]) - t) <= TOL_S
    ch = (d.get("a") or {}).get("chapters", [])
    last_ch = max((tsec(c.get("start", "0")) for c in ch), default=0)
    r = {
        "duration_min": round(dur / 60, 1),
        "sentences": len(sents),
        "sentences_placed_pct": round(100 * placed / max(1, len(sents))),
        "coverage_parts_of_10": len(parts),
        "parts_map": "".join("#" if parts[i] else "." for i in range(PARTS)),
        "share_in_last_half_pct": round(100 * sum(v for k, v in parts.items() if k >= PARTS // 2) / max(1, placed)),
        "last_chapter_at_pct": round(100 * last_ch / dur),
        "quotes": len(qs),
        "quotes_exact": res["exact"],
        "quotes_near90": res["near"],
        "quotes_not_found": res["not_found"],
        "quote_time_ok": f"{time_ok}/{time_n}",
        "not_found_examples": " | ".join(bad[:3]),
    }
    r.update(grounding(d))
    if other is not None:
        ow, ot = transcript(other)
        oidx = Index(ow, ot, float(other.get("duration") or 1))
        fp = sum(1 for _, s in sents if oidx.locate(s) is not None)
        r["control_placed_in_other_episode_pct"] = round(100 * fp / max(1, len(sents)))
    return r

def main(pairs, out):
    rows = [l.rstrip("\n").split("\t") for l in open(pairs, encoding="utf-8") if l.strip() and not l.startswith("#")]
    docs = [json.load(open(p, encoding="utf-8")) for _, _, p in rows]
    eps = sorted(set(r[0] for r in rows))
    res = []
    for (ep, var, p), d in zip(rows, docs):
        oth_ep = eps[(eps.index(ep) + 1) % len(eps)]
        other = next(dd for (e, _, _), dd in zip(rows, docs) if e == oth_ep)
        r = {"episode": ep, "variant": var, "file": p.split("/")[-1]}
        r.update(score(d, other))
        res.append(r)
        print(ep, var, r["coverage_parts_of_10"], r["parts_map"], f'{r["quotes_exact"]}+{r["quotes_near90"]}/{r["quotes"]}', r["quote_time_ok"], "ctrl", r["control_placed_in_other_episode_pct"], "spec", r["specifics"], "grounded%", r["grounded_pct"], "hidden", r["specifics_from_text_before_agent_never_saw"], flush=True)
    with open(out, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(res[0]))
        w.writeheader()
        w.writerows(res)

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
