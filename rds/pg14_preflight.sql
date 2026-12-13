-- ============================================================================
-- pg14_preflight.sql — read-only RDS PostgreSQL upgrade-readiness diagnostic
-- Source: https://ackly.app/rds/
-- Target: Amazon RDS for PostgreSQL 14 (also runs on 13-17)
-- Run:    psql "host=<endpoint> port=5432 dbname=<db> user=<master>" -f pg14_preflight.sql
-- Safety: SELECT only. Zero data or catalog writes. Run per database.
-- ============================================================================

-- 1. ENGINE VERSION -----------------------------------------------------------
SELECT current_database()                          AS database,
       version()                                   AS full_version,
       current_setting('server_version_num')::int  AS version_num,
       current_setting('server_version_num')::int / 10000 AS major_version;
-- PG14 standard support ends 2027-02-28; Extended Support surcharge auto-starts 2027-03-01.

-- 2. EXTENSIONS: installed vs available, upgrade blockers ---------------------
SELECT e.extname,
       e.extversion                    AS installed_version,
       a.default_version               AS available_default,
       CASE WHEN e.extversion <> a.default_version
            THEN 'UPDATE NEEDED (ALTER EXTENSION ... UPDATE)'
            ELSE 'current' END         AS status,
       CASE
         WHEN e.extname IN ('postgis','postgis_raster','postgis_topology',
                            'postgis_tiger_geocoder','address_standardizer',
                            'address_standardizer_data_us')
           THEN 'PostGIS family: upgrade BEFORE engine upgrade (postgis_extensions_upgrade())'
         WHEN e.extname IN ('pglogical','pgactive')
           THEN 'Replication ext: check target-version compatibility; pre-14.25 lacks CVE-2026-6460 fix'
         WHEN e.extname = 'pg_stat_statements'
           THEN 'Keep in shared_preload_libraries in new parameter group; ALTER EXTENSION UPDATE after upgrade'
         ELSE '' END                   AS upgrade_note
FROM pg_extension e
JOIN pg_available_extensions a ON a.name = e.extname
ORDER BY e.extname;

-- Non-standard extension versions block upgrades: expect 0 rows.
SELECT extname, extversion
FROM pg_extension
WHERE extversion ~ '(next|dev|unpackaged)';

-- 3. LOGICAL REPLICATION READINESS --------------------------------------------
-- wal_level must be 'logical' for blue/green major upgrades and side-by-side logical replication.
SELECT name, setting, unit
FROM pg_settings
WHERE name IN ('wal_level','max_replication_slots','max_wal_senders',
               'max_worker_processes','rds.logical_replication');

-- Existing replication slots: logical slots BLOCK in-place pg_upgrade.
SELECT slot_name, slot_type, database, active,
       confirmed_flush_lsn,
       pg_size_pretty(pg_current_wal_lsn() - confirmed_flush_lsn) AS wal_retained
FROM pg_replication_slots;

-- Tables without a primary key: inserts-only under logical replication.
-- relreplident: d=default, n=nothing (UPDATE/DELETE cannot replicate), f=full, i=index
SELECT n.nspname                                   AS schema,
       c.relname                                   AS table_name,
       c.reltuples::bigint                         AS approx_rows,
       pg_size_pretty(pg_total_relation_size(c.oid)) AS total_size,
       c.relreplident                              AS replica_identity
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE c.relkind IN ('r','p')
  AND n.nspname NOT IN ('pg_catalog','information_schema')
  AND n.nspname NOT LIKE 'pg_toast%'
  AND NOT EXISTS (SELECT 1 FROM pg_index i
                  WHERE i.indrelid = c.oid AND i.indisprimary)
ORDER BY pg_total_relation_size(c.oid) DESC;

-- 4. LARGE TABLES, BLOAT INDICATORS, LARGE OBJECTS ----------------------------
SELECT schemaname, relname,
       pg_size_pretty(pg_total_relation_size(relid)) AS total_size,
       n_live_tup, n_dead_tup,
       CASE WHEN n_live_tup + n_dead_tup > 0
            THEN round(100.0 * n_dead_tup / (n_live_tup + n_dead_tup), 1)
            ELSE 0 END                               AS dead_tuple_pct,
       last_autovacuum, last_autoanalyze
FROM pg_stat_user_tables
ORDER BY pg_total_relation_size(relid) DESC
LIMIT 25;

-- Large objects stretch pg_upgrade downtime; review before upgrading.
SELECT c.relname,
       c.reltuples::bigint                          AS approx_rows,
       pg_size_pretty(pg_total_relation_size(c.oid)) AS size
FROM pg_class c
WHERE c.oid IN ('pg_largeobject'::regclass, 'pg_largeobject_metadata'::regclass);

-- Invalid/not-ready indexes: fix before upgrade. Expect 0 rows.
SELECT n.nspname AS schema, c.relname AS index_name, i.indisvalid, i.indisready
FROM pg_index i
JOIN pg_class c ON c.oid = i.indexrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE NOT i.indisvalid OR NOT i.indisready;

-- 5. ACTIVE PREPARED TRANSACTIONS AND OTHER BLOCKERS --------------------------
-- Prepared transactions block pg_upgrade. Expect 0 rows.
SELECT transaction, owner, database, prepared
FROM pg_prepared_xacts;

-- User-created roles starting with pg_ fail prechecks. Expect 0 rows.
SELECT rolname
FROM pg_roles
WHERE rolname LIKE 'pg\_%' ESCAPE '\'
  AND oid >= 16384;

-- 'unknown' type columns fail prechecks. Expect 0 rows.
SELECT table_schema, table_name, column_name
FROM information_schema.columns
WHERE data_type = 'unknown';

-- Long-running / idle-in-transaction sessions: drain before upgrade or switchover.
SELECT pid, usename, state,
       now() - xact_start  AS xact_age,
       now() - query_start AS query_age,
       left(query, 80)     AS query_preview
FROM pg_stat_activity
WHERE xact_start IS NOT NULL
  AND state IN ('active','idle in transaction')
  AND now() - xact_start > interval '5 minutes'
ORDER BY xact_start;

-- 6. COLLATION AND ENCODING ---------------------------------------------------
SELECT datname,
       pg_encoding_to_char(encoding) AS encoding,
       datcollate, datctype
FROM pg_database
WHERE datistemplate = false;

-- libc collation version drift (glibc change risk). Rows returned = REINDEX affected text indexes.
SELECT n.nspname            AS schema,
       c.collname,
       c.collversion        AS recorded_version,
       pg_collation_actual_version(c.oid) AS actual_version
FROM pg_collation c
JOIN pg_namespace n ON n.oid = c.collnamespace
WHERE c.collprovider = 'l'
  AND c.collname NOT IN ('C','POSIX')
  AND c.collversion IS DISTINCT FROM pg_collation_actual_version(c.oid);

-- 7. STORAGE HEADROOM SNAPSHOT ------------------------------------------------
-- AWS recommends 15-20% free storage (CloudWatch FreeStorageVolume) for major upgrades.
SELECT pg_size_pretty(sum(pg_total_relation_size(c.oid))) AS user_data_size
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE c.relkind IN ('r','m','i','p')
  AND n.nspname NOT IN ('pg_catalog','information_schema')
  AND n.nspname NOT LIKE 'pg_toast%';
