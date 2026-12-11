# CJI-003 — production installation gate

No production DDL executed. No new Render resource or billing change.
Render PostgreSQL 18, 10 GB provisioned, 256 MiB RAM. 2026-12-11 06:18 ET latest sample ~108 MiB memory, 0.0087 CPU cores of 0.1, zero active connections. One hour of samples only, not proof of long-term capacity. External DB allowlist empty; keep it that way. Connector SQL read-only, cannot execute migrations.

1. From authorized internal Render shell/client, run 003_preflight.sql against intended DB with owner-approved credentials (never print DSN). Confirm DB identity, disk usage in dashboard, schema/role collisions, public schema grants, role memberships and object ownership. Record no secrets.
2. Verify recent database backup and restoration procedure with backup guardian; confirm CJI schema would be included and rights allow backup. Check storage headroom and sustained workload. Do not assume backup covers CJI.
3. Prepare production-specific owner migration after reviewing actual preflight. Pilot 002_permissions.sql intentionally refuses non-pilot DB. Use dedicated login with no Charts privileges and no inherited roles other than collector; audit PUBLIC grants. Reader separate. Keep migration owner credentials outside runtime.
4. Configure private DSN, bounded statement/lock timeouts, per-source serialization and manual single-run first. Production adapter currently refuses non-pilot DB; change only in reviewed release after deployment gates. No recurring collection until source terms review and explicit activation.
5. Validate two live manual runs, persistence, duplicates, permission denials, backup and resource usage; enable schedule only after approval. Roll back service by disabling collector first; preserve archived data, never drop Charts tables. Do not widen DB IP allowlist or modify existing service to run arbitrary SQL.
