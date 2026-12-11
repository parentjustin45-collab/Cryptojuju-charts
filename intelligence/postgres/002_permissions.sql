-- Pilot migration only. Run as disposable database owner.
-- Production role names/collisions, memberships, PUBLIC grants and ownership must be audited first.
BEGIN;
DO $$
BEGIN
 IF current_database() <> 'cji_pilot' THEN
   RAISE EXCEPTION 'Pilot migration refuses non-pilot database';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='cji_collector') THEN
   CREATE ROLE cji_collector NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='cji_reader') THEN
   CREATE ROLE cji_reader NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
 END IF;
END $$;
REVOKE ALL ON SCHEMA cji FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA cji FROM PUBLIC, cji_collector, cji_reader;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA cji FROM PUBLIC, cji_collector, cji_reader;
GRANT USAGE ON SCHEMA cji TO cji_collector, cji_reader;
GRANT SELECT ON cji.sources, cji.collection_runs, cji.event_versions, cji.observation_versions TO cji_collector, cji_reader;
GRANT INSERT ON cji.collection_runs, cji.event_versions, cji.observation_versions TO cji_collector;
GRANT UPDATE (finished_at,status,seen,inserted,error_message) ON cji.collection_runs TO cji_collector;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA cji TO cji_collector;
COMMIT;
