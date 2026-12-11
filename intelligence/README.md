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

Status: first hosted run ingested 15 Fed items in temporary SQLite, then failed on Canadian RSS (403). Valet adapter and independent hosted tests committed; new run must be checked before declaring both sources validated. No production deployment, historical backfill, or active agent.
