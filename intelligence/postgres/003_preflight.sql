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
-- Confirm actual connected role capabilities, without exposing credentials.
SELECT current_database() = 'cryptojuju_tv_momentum_pilot_db' AS expected_production_db,
       current_setting('server_version_num')::int / 10000 = 18 AS postgres18,
       pg_has_role(current_user, d.datdba, 'USAGE') AS database_owner_effective,
       has_database_privilege(current_user, d.oid, 'CREATE') AS can_create_schema,
       r.rolcreaterole AS can_create_roles,
       r.rolsuper AS superuser,
       current_setting('transaction_read_only') = 'on' AS read_only_probe
FROM pg_database d JOIN pg_roles r ON r.rolname=current_user
WHERE d.datname=current_database();
SELECT rolname, rolcanlogin, rolsuper, rolcreaterole, rolcreatedb, rolreplication, rolbypassrls
FROM pg_roles WHERE rolname IN ('cji_collector','cji_reader','cji_ingest_login','cji_readout_login');
SELECT nspname, nspacl FROM pg_namespace
WHERE nspname NOT LIKE 'pg_%' AND nspname <> 'information_schema' ORDER BY nspname;
ROLLBACK;
-- Database size is NOT disk free space. Compare with Render disk metrics/dashboard.
