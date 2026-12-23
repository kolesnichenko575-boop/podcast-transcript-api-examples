# Did the answers get better, not just faster? (9 episodes, before vs after)


## Result (sum over 9 episodes, one run each)

| Metric | Before (12K chars) | After (full transcript) |
|---|---|---|
| Concrete details (numbers, names) in the pack | 288 | **432** (+50 %) |
| …of them found **only** in transcript text the before-agent never received | 5 | **133** |
| Details found nowhere in transcript, title or description | 13 | 22 (see note 3) |
| Quotes shown to the reader that are word-for-word in the transcript | 67 / 67 (100 %) | 68 / 68 (100 %) |
| Quotes the model proposed that the verifier had to drop | 1 of 68 | 2 of 70 |
| Quote timestamps within ±60 s of the real spot | 67 / 67 | 68 / 68 |
| Episode tenths with at least one sentence of the pack (max 90) | 89 | 86 |
| Pack sentences traceable to one spot in the transcript, median | 71 % | 81 % |

Per episode, details from never-seen text (before → after):

| Episode | Length | Before-agent saw | Before | After | Examples only the after-agent could know |
|---|---|---|---|---|---|
| Cameron Hanes KHC 227 | 131 min | 10.6 % | 1 | 15 | Alaskan, Montana, South Carolina, Uber |
| Between Two Beers | 94 min | 10.5 % | 0 | 5 | Mandarin, "University" |
| Afford Anything | 92 min | 14.5 % | 2 | 44 | Buffett timeline 1930…1965, 19.7 % |
| Syntax 1060 | 56 min | 21.5 % | 1 | 24 | PlanetScale, Prisma, Neon, IAM, DNS |
| Crime Junkie | 52 min | 24.2 % | 1 | 30 | Alicia, Anna, 2016, 50,000 |
| HBR IdeaCast | 25 min | 46.7 % | 0 | 4 | Apple, teal |
| NVIDIA AI Podcast | 25 min | 52.3 % | 0 | 5 | MIT, Nobel Prize, 2020/2021 |
| DIY Money * | 24 min | 58.3 % | 0 | 4 | $2,500, $50,000 |
| The ONE Thing | 20 min | 60.6 % | 0 | 2 | 2027, York |

The gain grows with episode length: on long episodes the old prompt was a 10–25 % slice, so most specific facts were simply not there.

## Method (deterministic, no LLM, no network, Python stdlib)

Script: `quality_eval.py` (in this folder). It imports the production `dfy.py` prompt builder, which is not public, so it runs on my server; the CSV holds every per-run number. Input: the saved pack JSON of each run (`~/dfy/batch1412`), which holds the Deepgram transcript (`cues` with times) and everything the agent wrote.

1. **What the before-agent saw.** We call the production prompt builder itself (`dfy.paragraphs()` + `dfy.material()` with the old `AI_CHARS=12000`) on the same transcript. The visible share it returns is within one percentage point of the `context.coverage` value Sentry recorded for each FIX=2 run (0.606, 0.467, 0.242, 0.215, 0.523, 0.145, 0.105, 0.106, 0.583).
2. **Concrete details.** From summary, takeaways, blog, newsletter, LinkedIn, X thread, Instagram and quotes we take every number and every capitalised word that is not the first word of a sentence (hashtags removed). A detail is *grounded* if it occurs in the transcript or in the episode title/description. It is *from never-seen text* if it is in the transcript but neither in the before-agent's prompt nor in the title/description.
3. **Quotes.** Lowercase, strip punctuation, search the quote in the transcript as one string (exact). Otherwise ≥90 % of its words in order in one place (near). Timestamp check: the time printed next to the quote vs where the words really are (±60 s). Dropped quotes come from the run logs (`quotes from AI N` vs `quotes M`; for DIY Money the FIX=2 log is used).
4. **Time coverage.** Episode cut into 10 equal parts. Each pack sentence is placed at the 120-word transcript window sharing the most rare words with it (IDF-weighted, ≥3 shared rare words and ≥40 % of the sentence's rare words). Control: every pack is also placed against a *different* episode's transcript; 9 % (before) and 14 % (after) of sentences still get placed there (median), so differences below ~10 points in this metric are noise.

## Honest notes / what did not improve

1. **Quotes did not improve.** They were already 100 % verbatim before, because `verify_quotes` drops any quote not found word-for-word. The model's raw proposal was off 1 time in 68 before and 2 in 70 after.
2. **Time coverage did not improve.** The old `material()` cut every minute to the same share instead of cutting the end, so the before-agent touched every part of the episode, just shallowly. After the fix 4 packs leave one tenth empty (before: 2).
3. **"Not found anywhere" is mostly a matching artefact, not invented facts.** Hand check: "72" = "seventy two hours", "35158" = "thirty five thousand one hundred and fifty eight days", "11" = part of a phone number. The other items were not checked by hand.
4. One run per variant, so model randomness is not averaged out. More details also partly means longer, denser writing. The cleanest signal is row 2: the before-agent physically could not know those facts.
5. \* DIY Money: the FIX=2 rerun file was overwritten before it was copied, so "before" here is the original production pack of the same episode (same 12K limit, earlier run).

Files: `quality_9x2.csv` (all columns per run), `quality_eval.py`. Re-run (on my server): `python3 quality_eval.py pairs.tsv quality_9x2.csv`, about 1 s.
