# CryptoJuju Intelligence — V0.1 (CJI-001)

Experimental parallel project. CryptoJuju Charts remains the primary product. No production integration, deployment, paid service, scheduled job, API keys or database migration authorized by this prototype.

## Pilot

Python 3.10+ standard library, one manual run, explicit separate SQLite path. This is a disposable proof of concept, not the future PostgreSQL database.

```sh
python intelligence/collector.py --self-test
python intelligence/collector.py --db /tmp/cji-pilot.sqlite --source all
```

Sources: Federal Reserve monetary policy RSS (https://www.federalreserve.gov/feeds/feeds.htm) and Bank of Canada Valet API (https://www.bankofcanada.ca/valet/docs), series V39079, recent five business-day observations. Canadian press RSS returned HTTP 403 and is paused; do not bypass access controls. Valet is a separate documented public data service, not a replacement for press releases. Respect https://www.bankofcanada.ca/terms/ (attribution, accuracy, request limits and paid-service disclosure). Store only source, title, URL, publisher date as supplied, parsed UTC date when valid, and UTC first observed time. Do not store full articles. Verify each source's terms before any recurring collection or redistribution.

Valet observations are stored separately (series, observation date, decimal value, unit, source URL, first-seen UTC); observation date is not publication time. Distinct revised values are preserved; a return to an earlier value is not a full revision chronology. Repeated RSS collection is idempotent per source and URL; cross-source deduplication and corrections/versioning are deferred. Missing or ambiguous publication times stay null. For forward tests use first observed time; retrospective studies require independently verified historical availability and revision timestamps. No trade execution or signal changes.

## Gates before any deployment

1. Run offline fixture test and two live manual collections, verify actual feeds, UTC timestamps, counts, duplicate suppression and errors.
2. Review current Render resources, costs, and storage; design isolated PostgreSQL schema or separate database with a dedicated least-privilege user, collection logs, source license registry and revision history. Do not run a migration against production.
3. Add bounded polling, retries with backoff, health checks, retention, backups and alerting. Request approval before recurring services or new cost.
4. Extend official data feeds (macro releases, historical vintages, permitted market OHLC) and measure reactions across BTC, ETH, SOL, equities, FX and commodities. Backfill target: five years where licensed and available, not assumed complete.
5. Validate out-of-sample correlations and event studies, controlling for data leakage and confounders. Only then consider a read-only context integration with Charts.

Status (2026-12-11): CJI-002 pilot PASSED for Fed RSS and BoC Valet. [Hosted run 48758624766](https://github.com/parentjustin45-collab/Cryptojuju-charts/actions/runs/48758624766), tested commit e372935d024b07eaf5894e4ffc7d9e306c1e9a94. Fed job 149892456850: 15 events inserted, 15 valid publication dates, exact replay inserted 0, second live request inserted 0 (15 duplicates). BoC job 149892457125: 5 observations inserted, 5 valid observation dates, exact replay inserted 0, second live request inserted 0 (5 duplicates). Both fixture tests and SQLite integrity checks passed. Temporary separate databases only. Canadian press RSS remains paused after HTTP 403; Valet is validated for numerical observations only. Next gate: isolated permanent PostgreSQL design and resource review. No production deployment, historical backfill, or active agent.
