 correlation CJI-002 validation record — 2026-12-10

- Exact collector blob tested: `a77ee29143265a207efb2b95a054df4efdfdcea9` (local Git blob hash matched GitHub).
- `python collector.py --self-test`: PASS. Two synthetic RSS entries inserted on first pass; zero on replay; first-seen timestamp retained; valid date normalized to UTC; missing date retained as NULL; DOCTYPE rejected.
- Manual live attempt: both sources failed with temporary DNS resolution failure in the isolated test environment. No real entries confirmed.
- Both feed URLs match the official RSS directories of the Federal Reserve and Bank of Canada. XML responses not independently verified by web access.
- Hosted validation workflow added in commit `77932e6ccc1f7bffff868e097bfbd57e6a114353`: temporary SQLite database, two live collections, per-source counts and duplicate assertions. No run visible at first check. Do not mark live validation passed until logs confirm it.
- No production DB, Render service, paid API or schedule configured.
