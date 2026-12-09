# Dummy data for live testing

One capybara sanctuary, seeded into every engine ypacapy talks to. Each script is safe to re-run: it drops and rebuilds only its own objects.

| Engine | File | Creates |
| --- | --- | --- |
| PostgreSQL 13+ | `postgres.sql` | schemas `sanctuary`, `shop`, `lab` in the database you pick |
| MySQL 8.0+ / MariaDB 10.6+ | `mysql.sql` | databases `capy_sanctuary`, `capy_shop`, `capy_lab` |
| SQLite 3.37+ | `sqlite.sql` | tables in the file you pick (`shop_`, `lab_` prefixes stand in for schemas) |
| SQL Server 2019+ / Azure SQL Edge | `mssql.sql` | database `capy` with schemas `sanctuary`, `shop`, `lab` |
| CockroachDB 24.1+ | `cockroach.sql` | schemas `sanctuary`, `shop` and the enum `public.capy_mood` in the database you pick |
| ClickHouse 24.8+ | `clickhouse.sql` | databases `capy_sanctuary` (2M sightings, a dictionary, a materialized view) and `capy_lab` |
| Cassandra 4.1+ / ScyllaDB | `cassandra.cql` | keyspaces `capy_sanctuary` (a user type, collections, a static column, a counter table, 24 sightings in one partition for paging) and `capy_lab` |
| Oracle 19c+ / Oracle Free 23ai | `oracle.sql` | users (schemas) `FINANCE` (the preview's ERP: invoices, the ledger, a package, views, sequences), `HR` and `AUDIT`, password `capy` |
| MongoDB 6.0+ | `mongo.js` | databases `capy` and `capy_archive` |
| Redis 6.2+ | `redis.sh` | keys `capy:*` (plus `capy/…`, `capy.…`) in databases 0 and 1 |
| Elasticsearch 8+ / OpenSearch 2+ | `elastic.sh` | indices `capy_*`, `capy-logs-2026.12.*`, `.capy-hidden`, data stream `capy-metrics` |
| Qdrant 1.10+ | `qdrant.sh` | collections `capy_capybaras`, `capy_sounds`, `capy_empty`, alias `capy_live` |

## Load it

```sh
# PostgreSQL
createdb capy
psql -d capy -f dev/seed/postgres.sql

# MySQL / MariaDB
mysql -u root -p < dev/seed/mysql.sql

# MariaDB in Docker (a local one: docker run -d --name capy-maria -e MARIADB_ROOT_PASSWORD=capy -p 3307:3306 mariadb:11.8)
docker exec -i capy-maria mariadb -uroot -pcapy < dev/seed/mysql.sql

# SQLite
sqlite3 ~/capy.sqlite < dev/seed/sqlite.sql

# SQL Server (sqlcmd 18+ checks the certificate: -C trusts a local server's self-signed one)
sqlcmd -S localhost,1433 -U sa -P '<pw>' -C -i dev/seed/mssql.sql

# CockroachDB (a local one: docker run -d -p 26257:26257 cockroachdb/cockroach start-single-node --insecure)
psql "postgresql://root@localhost:26257/defaultdb?sslmode=disable" -c 'create database if not exists capy'
psql "postgresql://root@localhost:26257/capy?sslmode=disable" -f dev/seed/cockroach.sql

# ClickHouse (a local one: docker run -d --name capy-ch -p 8123:8123 -e CLICKHOUSE_PASSWORD=capy clickhouse/clickhouse-server:25.8)
docker exec -i capy-ch clickhouse-client --password capy --multiquery < dev/seed/clickhouse.sql

# Cassandra (a local one: docker run -d --name capy-cass -p 9042:9042 cassandra:5.0; sign-in is off unless
# cassandra.yaml sets authenticator: PasswordAuthenticator, then the role is cassandra / cassandra)
docker exec -i capy-cass cqlsh -u cassandra -p cassandra < dev/seed/cassandra.cql

# Oracle, as SYSTEM in the pluggable database (a local one: docker run -d --name capy-oracle -p 1521:1521
# -e ORACLE_PASSWORD=capy gvenzl/oracle-free:23-slim; it takes a minute or two to say DATABASE IS READY TO USE)
docker exec -i capy-oracle sqlplus -s system/capy@FREEPDB1 < dev/seed/oracle.sql

# MongoDB
mongosh "mongodb://localhost:27017" dev/seed/mongo.js

# Redis (any redis-cli flags pass through)
bash dev/seed/redis.sh
bash dev/seed/redis.sh -h 127.0.0.1 -p 6380 -a secret

# Elasticsearch / OpenSearch (the base URL, then any curl flags)
bash dev/seed/elastic.sh
bash dev/seed/elastic.sh https://localhost:9200 -u elastic:secret -k

# Qdrant (the base URL, then any curl flags)
bash dev/seed/qdrant.sh
bash dev/seed/qdrant.sh https://localhost:6333 -H 'api-key: <key>'
```

No local server? Pipe the file into a container instead:

```sh
docker exec -i <mysql-container> mysql -uroot -p<pw> < dev/seed/mysql.sql
docker exec -i <mongo-container> mongosh --quiet --file /dev/stdin < dev/seed/mongo.js
```

No SQL Server on an Apple Silicon Mac? SQL Server 2022's image needs Rosetta (colima: `colima start --vm-type vz --vz-rosetta`). Azure SQL Edge runs natively on arm64 and takes the seed as is:

```sh
docker run -d --name capy-mssql -e ACCEPT_EULA=Y -e 'MSSQL_SA_PASSWORD=<pw>' -p 1433:1433 mcr.microsoft.com/azure-sql-edge
```

Connect from ypacapy with Encrypt set to "On, without checking the certificate".

The Azure SQL Edge image ships no `sqlcmd`. Without one on the Mac, seed it through ypacapy's own `GO` split, from `src-tauri`:

```sh
YPACAPY_TEST_MSSQL=localhost:1433 YPACAPY_TEST_MSSQL_PW='<pw>' YPACAPY_TEST_MSSQL_SEED=1 cargo test --lib seed_script_runs -- --ignored
```

## What to test where

Names below use the Postgres layout. MySQL uses `capy_<schema>.<table>`, SQLite uses `<table>`, `shop_<table>` or `lab_<table>`. SQL Server uses the Postgres names in database `capy`.

### Schema tree and connections

| Feature | Use |
| --- | --- |
| Databases, schemas | PG: 3 schemas. MySQL: 3 databases. Mongo: `capy` + `capy_archive`. Redis: db 0 and db 1 |
| Views, materialized views | `sanctuary.v_capybara_summary`, `shop.v_order_totals`, `sanctuary.mv_daily_grams` (PG) |
| Foreign tables | `lab.etc_shells` (PG, needs superuser for `file_fdw`; skipped with a notice otherwise) |
| Functions, procedures | `sanctuary.capy_age`, `lab.nap`, `lab.reset_scratch`, MySQL `capy_shop.refund_order` |
| Partitions | `lab.metrics` and its three partitions (PG) |
| Planner-estimate row counts | `lab.events` (20,000), `sanctuary.feedings` (5,000) |
| Heartbeat | any SQL, Mongo or Redis connection; SQLite is never pinged |

### SQL console

| Feature | Try |
| --- | --- |
| Row limit, Next / Previous | `SELECT * FROM lab.events;` (limit 100 added, 200 pages) |
| 10,000-row cap | `SELECT * FROM lab.events UNION ALL SELECT * FROM lab.events;` or a query the limit can't be added to |
| Warning: more than 100 rows | `SELECT * FROM sanctuary.feedings LIMIT 500;` |
| Warning: `UPDATE` without `WHERE` | `UPDATE lab.scratch SET n = 0;` |
| Cancel, statement timeout, Task manager | `SELECT lab.nap(60);` (PG), `SELECT capy_lab.nap(60);` (MySQL), or `SELECT pg_sleep(60);` / `SELECT SLEEP(60);` in two tabs |
| Error with `LINE n:` and caret | `SELECT name, FROM sanctuary.capybaras;` |
| Multi-statement run | `SELECT 1; SELECT * FROM sanctuary.habitats; SELECT now();` |
| DDL reloads the tree | `CREATE TABLE lab.tmp (id int); DROP TABLE lab.tmp;` |
| Autocomplete (tables, aliases, columns) | `SELECT c. FROM sanctuary.capybaras c JOIN sanctuary.habitats h ON h.id = c.habitat_id` |
| Single-column result hugs its column | `SELECT id FROM sanctuary.capybaras;` |
| Quoting | `SELECT "select", "has space" FROM lab."Mixed Case Table";` |

### Result grid and editing

| Feature | Use |
| --- | --- |
| Typed cells: booleans incl. `false` and `NULL` | `sanctuary.capybaras.is_vaccinated` (true / false / null), `lab.type_zoo` row `falsy` |
| JSON, arrays, bytes, UUID, intervals, money, ranges, enums | `lab.type_zoo` (one column per type), `sanctuary.capybaras.traits` / `tags` / `photo` |
| Extremes: NaN, ±Infinity, ±max ints, `infinity` dates, long text, big blobs | `lab.type_zoo` rows `extreme`, `negative` |
| Unicode, emoji, RTL, tabs, newlines | `lab.type_zoo` row `unicode`, `sanctuary.keepers` (Hana's note) |
| MySQL `BIT(1)`, `SET`, `YEAR`, `TIME` past 24 h, `POINT`, zero dates | `capy_lab.type_zoo`, `capy_lab.zero_dates` |
| SQLite loose and `STRICT` typing | `lab_type_zoo` rows `wrong types`, `bool as text`; `lab_strict_types` |
| Frozen PK columns, horizontal scroll | `lab.wide_table` (40 columns) |
| Edit in place, single PK | `sanctuary.capybaras`, `lab.scratch` |
| Edit in place, composite PK | `sanctuary.capybara_keepers`, `shop.order_items` |
| Edit refused: no PK, join, view | `lab.no_pk`, any join, `shop.v_order_totals` |
| Empty state | `lab.empty_table`; a filter that matches nothing |
| Export CSV / JSON / Markdown / text | anything; `lab.type_zoo` stresses escaping |

### Table tabs and column editor

| Feature | Use |
| --- | --- |
| `WHERE` filter, rows per page | `sanctuary.feedings` with `food = 'orange' AND finished = false` |
| Columns, indexes, foreign keys | `sanctuary.capybaras` (GIN, unique, self FK), `shop.orders` |
| Rename, retype, nullable, default, add, drop | `lab.alter_me` |
| `NOT NULL` on a column holding nulls must warn | `lab.alter_me.maybe_null` |
| Drop a column with an index or FK must warn / be refused | `lab.alter_me.indexed_col`, `lab.alter_me.habitat_id` |
| MySQL keeps charset, `AUTO_INCREMENT`, `ON UPDATE`, `INVISIBLE`, comment | `capy_lab.alter_me` (`legacy_name`, `id`, `updated_at`, `secret_note`) |
| MySQL generated column locked | `capy_lab.alter_me.full_label` |
| MySQL defaults shown as SQL | `capy_lab.alter_me`: `'pending'`, `(uuid())`, `CURRENT_TIMESTAMP`, `no_default` |

### ER diagrams

| Feature | Use |
| --- | --- |
| Whole schema | `sanctuary` (7 tables), `shop` (5) |
| One table plus its links | `sanctuary.capybaras` |
| Self reference | `capybaras.mother_id` |
| Many-to-many via composite PK | `capybara_keepers`, `order_items` |
| Cardinality `0..1` (one-to-one) | `capybara_profiles.capybara_id` (PK and FK) |
| Cross-schema tables, dashed | PG: `shop.adoptions → sanctuary.capybaras` and `sanctuary.capybara_profiles → shop.customers`. MySQL: `capy_shop.adoptions → capy_sanctuary.capybaras` |
| Views left out of the picker | `v_capybara_summary` |

### Write guard

| Statement | Try on |
| --- | --- |
| `DELETE`, `UPDATE`, `INSERT` | `lab.scratch` |
| `TRUNCATE`, `DROP` | `lab.scratch`, then `CALL lab.reset_scratch();` |
| `REPLACE` (MySQL) | `REPLACE INTO capy_lab.scratch (id, label) VALUES (1, 'x');` |
| Write hidden in a CTE / `EXPLAIN ANALYZE` | `WITH d AS (DELETE FROM lab.scratch WHERE id < 5 RETURNING *) SELECT * FROM d;` |
| `ALTER`, `CREATE`, `GRANT`, `REVOKE` | `lab.alter_me` |

### SQL Server (`capy`)

| Feature | Try |
| --- | --- |
| `top` added, Next with `offset … fetch` | `select * from lab.events order by id;` |
| No `order by`: one page, the pager says why | `select * from lab.events;` |
| A `top` of its own runs as written | `select top (500) * from sanctuary.feedings;` (and the more-than-100-rows warning) |
| Several result sets and `PRINT` in Messages | `exec sanctuary.capy_report 1;` |
| `GO` batches, `GO n` | `print 'one'`, `go`, `print 'again'`, `go 3`, each on its own line |
| Cancel and the statement timeout (attention) | `exec lab.nap 60;` |
| `Msg 208` with the script's line and batch | `select 1`, `go`, `select * from sanctuary.capybara;`, each on its own line |
| Guard: `EXEC` asks, `#temp` doesn't | `exec lab.reset_scratch;` vs `create table #t (id int); insert #t values (1);` |
| `CREATE PROCEDURE` is one create | `create procedure lab.p as begin update lab.scratch set n = 0 end` |
| Every type the grid reads | `select * from lab.type_zoo;` |
| `N'…'` edits, no primary key, column editor | `lab.type_zoo`, `lab.no_pk`, `lab.alter_me` |
| ER diagram across schemas | `shop` (`shop.adoptions` points at `sanctuary.capybaras`), self link on `sanctuary.capybaras` |

### Oracle (`FINANCE` on `FREEPDB1`)

Connect as `finance` / `capy` to `localhost:1521`, service `FREEPDB1`. The names are the preview's, not the sanctuary's.

| Feature | Try |
| --- | --- |
| `fetch first` added, Next with `offset … fetch next` | `select * from invoices order by issued_on desc;` (1,200 rows) |
| A `fetch first` of its own runs as written | `select * from vendor_notes order by id fetch first 5 rows only;` |
| Script split at `/`, DBMS_OUTPUT in Messages | `begin pkg_month_end.preview_close(p_period => '2026-11'); end;`, a `/` line, then `select * from month_end_preview;` |
| Guard: PL/SQL block, `MERGE`, `PURGE`, `FLASHBACK` | `exec rebuild_aging`; `merge into month_end_preview …`; `drop table x`, `flashback table x to before drop`, `purge recyclebin` |
| ORA-00942 on a quoted name, Drop the quotes and run | `select * from "invoices";` |
| CLOB, RAW, NUMBER to the digit, DATE with a time | `vendor_notes` (9004's credit limit is 18446744073709.551615; 9006 is a CLOB past 4,000 characters) |
| Cancel by `alter system cancel sql` | `begin dbms_session.sleep(60); end;` as `finance` |
| Cancel by closing the connection (no `alter system`) | the same as `hr` / `capy` |
| Estimates, and one missing | `gl_entries` (5,000), `month_end_preview` (no statistics, locked) |
| Edits by primary key, by ROWID | `invoices`, `invoice_lines` (composite key); `month_end_preview` (no key) |
| ER diagram | `FINANCE`: `invoices` → `vendors`, `invoice_lines`, `payments`, `gl_entries` → `invoices`, `vendor_notes` → `vendors` |
| Packages, procedures, functions, sequences in the tree | `PKG_MONTH_END`, `REBUILD_AGING`, `FN_NET_AMOUNT`, `INVOICES_SEQ`, `PAYMENTS_SEQ` |
| A reserved word as a schema | `AUDIT` (always quoted), identity columns in `AUDIT.EVENTS` and `AUDIT.LOGINS` |
| Oracle's own schemas folded | `SYS`, `SYSTEM`, `XDB` and the rest under one Oracle group |

The live tests in `src-tauri/src/db/oracle/tests.rs` make and drop their own tables:

```sh
YPACAPY_TEST_ORACLE='finance/capy@localhost:1521/FREEPDB1' cargo test --lib oracle -- --ignored
```

### MongoDB (`capy`)

| Feature | Use |
| --- | --- |
| Query bar with `ObjectId()`, `ISODate()`, `/regex/`, unquoted keys | `capybaras`: `{ name: /^b/i, born_on: { $gt: ISODate("2018-01-01") } }`, or `{ habitat_id: ObjectId("…") }` from a habitat |
| Project, Sort, Skip, Limit | `feedings` sorted `{ fed_at: -1 }` |
| Pager `1 – 20 of ~N`, click count with a filter | `events` (20,000), `feedings` (5,000) |
| Table view: missing fields hatched, per-field counts | `capybaras` (`bio`, `vet`, `photo`, `location`, `is_vaccinated` come and go), `events` |
| Mixed BSON types in one field | `capybaras.weight_kg` (decimal, sometimes a string) |
| Every BSON type | `type_zoo` (double, int32, int64, decimal128, UUID, binary, MD5, regex, timestamp, code, minKey, maxKey, NaN, -0, ±Infinity) |
| Folded objects and arrays in JSON cards | `orders.items`, `type_zoo` row `extreme` (200-item array, 6 levels deep) |
| Edit, duplicate, delete by `_id` | `scratch`; `odd_ids` has string, int, long, UUID, object, date and double `_id`s |
| Add document, Example from fields | `empty_coll` (empty), `capybaras` |
| Server-side validation error | `validated` (insert `{ name: "" }`) |
| Fields tab (dotted paths) | `capybaras` (`traits.measurements.length_cm`), `orders` |
| Indexes: unique, compound, text, 2dsphere, partial, sparse, hashed, TTL | `capybaras`, `orders`, `feedings`, `sessions` |
| Info (`$collStats`) for capped, time series, view | `recent_logs`, `pool_temps`, `v_capybara_summary` |
| Console | `db.orders.aggregate([{ $unwind: "$items" }, { $group: { _id: "$items.sku", qty: { $sum: "$items.qty" } } }])`, `db.capybaras.distinct("mood")`, `db.events.find({ kind: "nap" }).explain()` |
| Write guard | `db.scratch.deleteMany({})`, `db.scratch.drop()`, `db.scratch.renameCollection("scratch2")`, `$out` in an aggregate |

### Redis

| Feature | Use |
| --- | --- |
| Folders on `:` | `capy:capybara:*` (60), `capy:a:b:c:d:e:deep`, `capy::double` |
| Other separators (per connection) | `capy/slash/style/key`, `capy.dot.style.key` |
| SCAN about 1,000 at a time, Scan more | `capy:bulk:0001` … `capy:bulk:3000` |
| Every type | string, hash, list, set, zset (`capy:leaderboard:naps`, geo `capy:geo:habitats`), stream (`capy:stream:events`, has a consumer group) |
| Key tab paging | `capy:big:hash` (2,000 fields, HSCAN), `capy:queue:feedings` (500), `capy:big:set` (1,500), `capy:big:zset` (1,000), `capy:stream:events` (300) |
| String as pretty JSON, big number kept exact | `capy:config:json` (`12345678901234567890`), `capy:config:pretty` |
| Edit string (`SET … KEEPTTL`), hash (`HSET`, `HDEL`) | `capy:config:name`, `capy:session:day` (has TTL), `capy:habitat:mud-spa` |
| Locked: raw bytes, over 1 MB | `capy:bytes:png`, `capy:bytes:mixed`, `capy:big:string` (1.1 MB) |
| TTL timer, `EXPIRE`, `PERSIST` | `capy:session:*` (10 min to a week), some `capy:capybara:*` |
| `WRONGTYPE` offers the right command | `GET capy:capybara:1` |
| Write guard, `KEYS` ask | `DEL capy:scratch:1`, `KEYS capy:*` |
| Database number | db 1 has `capy:db1:*` |

### Elasticsearch and OpenSearch

| Feature | Use |
| --- | --- |
| Tree: indices, data streams, aliases | `capy_*`; `capy-metrics` (data stream); `capy_current` (one index), `capy_logs` (3 indices) |
| Daily indices fold into one row | `capy-logs-2026.12.01` … `03` show as `capy-logs-2026.12.*` |
| Health chip (only when not green), closed | `capy_feedings` (yellow on one node: its replica has nowhere to go), `capy_closed` |
| Show hidden | `.capy-hidden` |
| Pager `1 – 20 of ~N`, count with a query | `capy_feedings` (5,000) with `{ "term": { "food": "orange" } }` |
| Past 10,000 without a sort, then with one (search_after) | `capy_events` (12,000): size 1000, Next ten times; then sort `[{ "seq": "asc" }]` |
| Mapping: object, nested, multi-field, scaled_float, date format, not indexed | `capy_capybaras` |
| Query box errors: not JSON, 400 from the server | `{ "term": { "mood" "calm" } }`; `{ "range": { "weight_kg": { "gte": "lots" } } }` on `capy_capybaras` |
| Console: hits, aggregation buckets, `_cat` as a table and as text | `GET capy_capybaras/_search`; `GET capy_feedings/_search` with `"size": 0, "aggs": { "by_food": { "terms": { "field": "food" } } }`; `GET _cat/indices/capy*?v` |
| "did you mean" fix | `GET capy_capybaras/_search` with `{ "query": { "match_phrse": { "name": "capy 1" } } }` |
| Write guard | `POST capy_scratch/_delete_by_query` with `{ "query": { "range": { "n": { "lt": 50 } } } }`; `DELETE capy_scratch`; `POST _bulk` |

### Qdrant

| Feature | Use |
| --- | --- |
| Tree: collections, aliases | `capy_capybaras`, `capy_sounds`, `capy_empty`; `capy_live` points at `capy_capybaras` |
| Named, sparse and on-disk vectors | `capy_capybaras`: `text` (8), `photo` (4, on disk), `tags` (sparse, IDF) |
| Browse pages on `next_page_offset` | `capy_sounds` (1,500): limit 1000, Next |
| Filter, count with a filter | `capy_live` with `{ "must": [{ "key": "habitat.name", "match": { "value": "river" } }] }` (4 points) |
| Order by an indexed field, and one without an index | `age` on `capy_capybaras`; `weight_kg` offers Create an index |
| Similar to, Vector, wrong length | Find similar on any card; paste `[1, 0, 0, 0, 0, 0]` on `capy_sounds`, then a 5-number list |
| Info, Payload index | `capy_capybaras` (`habitat.name` keyword, `age` integer) |
| Empty state | `capy_empty` |
| Write guard | `POST collections/capy_sounds/points/delete` with `{ "points": [1] }`; `DELETE collections/capy_empty` |
