-- CJI-003 v1. Pilot only; do not execute against Charts production.
BEGIN;
CREATE SCHEMA IF NOT EXISTS cji;
REVOKE ALL ON SCHEMA cji FROM PUBLIC;
CREATE TABLE IF NOT EXISTS cji.sources (
  source_id text PRIMARY KEY,
  endpoint text NOT NULL,
  terms_url text NOT NULL,
  kind text NOT NULL CHECK(kind IN ('rss','observations')),
  approved_recurring boolean NOT NULL DEFAULT false
);
INSERT INTO cji.sources(source_id,endpoint,terms_url,kind) VALUES
 ('fed','https://www.federalreserve.gov/feeds/press_monetary.xml','https://www.federalreserve.gov/disclaimer.htm','rss'),
 ('boc','https://www.bankofcanada.ca/valet/observations/V39079/json?recent=5','https://www.bankofcanada.ca/terms/','observations')
ON CONFLICT(source_id) DO NOTHING;
CREATE TABLE IF NOT EXISTS cji.collection_runs (
  run_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source_id text NOT NULL REFERENCES cji.sources,
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  finished_at timestamptz,
  status text NOT NULL DEFAULT 'running' CHECK(status IN ('running','success','error')),
  seen integer NOT NULL DEFAULT 0 CHECK(seen>=0),
  inserted integer NOT NULL DEFAULT 0 CHECK(inserted>=0 AND inserted<=seen),
  error_message text
);
CREATE TABLE IF NOT EXISTS cji.event_versions (
  version_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source_id text NOT NULL REFERENCES cji.sources,
  url text NOT NULL CHECK(url LIKE 'https://%'),
  title text NOT NULL CHECK(length(title)>0),
  published_raw text,
  published_utc timestamptz,
  observed_at timestamptz NOT NULL,
  run_id bigint NOT NULL REFERENCES cji.collection_runs,
  UNIQUE(run_id,source_id,url)
);
CREATE INDEX IF NOT EXISTS cji_event_latest ON cji.event_versions(source_id,url,version_id DESC);
CREATE INDEX IF NOT EXISTS cji_event_observed ON cji.event_versions(observed_at);
CREATE TABLE IF NOT EXISTS cji.observation_versions (
  version_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source_id text NOT NULL REFERENCES cji.sources,
  series text NOT NULL,
  observation_date date NOT NULL,
  value numeric NOT NULL,
  unit text NOT NULL,
  source_url text NOT NULL,
  observed_at timestamptz NOT NULL,
  run_id bigint NOT NULL REFERENCES cji.collection_runs,
  UNIQUE(run_id,source_id,series,observation_date)
);
CREATE INDEX IF NOT EXISTS cji_obs_latest ON cji.observation_versions(source_id,series,observation_date,version_id DESC);
CREATE INDEX IF NOT EXISTS cji_obs_observed ON cji.observation_versions(observed_at);
COMMIT;
