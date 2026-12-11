-- Read-only. Run through an authorized internal connection; do not expose DB networking.
BEGIN READ ONLY;
SET LOCAL statement_timeout='5s';
SET LOCAL lock_timeout='1s';
SELECT current_database() AS database_name,
       current_setting('server_version') AS postgres_version,
       pg_database_size(current_database()) AS database_bytes,
       pg_size_pretty(pg_database_size(current_database())) AS database_size,
       EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='cji') AS cji_exists,
       (SELECT count(*) FROM pg_stat_activity WHERE datname=current_database()) AS connections;
SELECT rolname, rolcanlogin, rolsuper, rolcreaterole, rolcreatedb, rolreplication, rolbypassrls
FROM pg_roles WHERE rolname IN ('cji_collector','cji_reader','cji_ingest_login');
SELECT nspname, nspacl FROM pg_namespace
WHERE nspname NOT LIKE 'pg_%' AND nspname <> 'information_schema' ORDER BY nspname;
ROLLBACK;
-- Database size is NOT disk free space. Compare with Render disk metrics/dashboard.
