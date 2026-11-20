# Loop log

| Iter | Date | Items | Options T1/T2/T3 | Brief fidelity | Tests | Cost | Notes |
|---|---|---|---|---|---|---|---|
| 0 | 2026-11-19 | baseline (rev 00013) | T1: 1, T2: 2 | T1: "luxury" dropped silently; wife → 2 adults OK | pass (image build) | 2 searches, ~$0.001 | starting point |
| 1 | 2026-11-19 | More comfort plan (#42), hotel class from text, one "why fewer" line, skip trip screen when nothing to check, copy pass ("Lowest price") — rev 00014, `20dda9c` | T1: 2 (Lowest price 4★ $2,627; More comfort 5★ 9.8 $3,119), T2: 3, T3: 0 (blocked: no nonstop BOS–KIX) | T1 "luxury" → 4★+ inferred ✓; T3 "nonstop if possible" read as a hard rule ✗ (PM-6) | 144/144, both ways | 4 live searches (1 wasted on a wrong test date), Ignav 4, LiteAPI ~13, Anthropic < $0.01 | Next: PM-6 soft wishes so T3 gets plans; PM + Designer review loop 1 live; Designer #5–#6 |
