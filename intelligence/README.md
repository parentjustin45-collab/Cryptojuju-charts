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

## CJI-003 — PostgreSQL permanent-memory design (2026-12-11)

- Migration: `postgres/001_memory.sql`; four tables under schema `cji` only, two sources registered with recurring collection disabled until terms review.
- Adapter: `postgres_memory.py`; stages validated RSS/Valet data locally, logs per-source runs, keeps an append-only history of changed values/titles including A→B→A changes, and suppresses unchanged replays. The observation date is not a release timestamp.
- Validation: `test_postgres_memory.py`; disposable PostgreSQL 18 via GitHub Actions, fixture and real-data replay checks, failed-run audit, reconnect test. The adapter refuses a database not named cji_pilot.
- Render inventory confirmed: existing Charts PostgreSQL 18 is available, 10 GB allocated, 256 MB RAM, autoscaling disabled. Read-only SQL blocked by empty external IP allowlist; actual current free space, schemas and connections not verified. Do not widen networking.
- Deployment gates: confirm available space and load via internal authorized connection; review terms and retention; review schema collision and create a least-privilege CJI-specific role via owner-controlled migration (schema usage, table-specific SELECT/INSERT, UPDATE only for run status, identity sequence access; no Charts grants); test grants and backups; set bounded statement/lock timeouts and concurrency; production credentials only via private server environment. The pilot currently uses a disposable DB owner, not the production role.
- No Render production migration, new billable resource, permanent live ingestion or scheduled collection performed. No production data transferred. Next: validate hosted PostgreSQL tests, then approve a safe installation path.

### CJI-003 pilot validation result
2026-12-11 10:50 UTC: PASS on [run 48767450557](https://github.com/parentjustin45-collab/Cryptojuju-charts/actions/runs/48767450557), job 149922696420, commit 820940491741c7d57cbaad66953d9c6aeb109486. Migration replay, unchanged replay suppression, A→B→A revisions, failed-run audit, reconnection and real-data persistence passed. Fed: 15 inserted, replay 0; BoC: 5 inserted, replay 0. PostgreSQL test container is disposable and its data are not a permanent production archive. Production install remains gated on internal access, resource and permissions review, and backups.

### CJI-003 — permissions and deployment preflight (2026-12-11)
[Run 48771868664](https://github.com/parentjustin45-collab/Cryptojuju-charts/actions/runs/48771868664), job 149937781746, 11:19 UTC: PASS. Restricted collector insert/replay, reader SELECT, 11 forbidden operations rejected (including fixture Charts schema access). Pilot roles NOLOGIN; actual production roles, PUBLIC grants and memberships not audited yet. Added `postgres/003_preflight.sql` and `postgres/DEPLOYMENT.md`. Latest Render memory 108 MiB / 256 MiB, CPU ~0.0087/0.1 cores, zero connections at sampled instant. Disk free space and backup scope unverified. Production DDL remains blocked: available Render query connector is read-only and external allowlist is empty. No network, billing, service or production DB changes.
