-- ypacapy dummy data: ClickHouse 24.8+
--
--   docker run -d --name capy-ch -p 8123:8123 -e CLICKHOUSE_PASSWORD=capy clickhouse/clickhouse-server:25.8
--   docker exec -i capy-ch clickhouse-client --password capy --multiquery < dev/seed/clickhouse.sql
--
-- Safe to re-run: it drops and rebuilds the databases capy_sanctuary and capy_lab.
--
-- What it covers: UInt64 ids past 2^53 and Decimal(18,4) (ClickHouse sends both as text, so the grid must keep
-- every digit), Nullable, LowCardinality, Array, Map, Tuple, Enum8, DateTime64 and UUID columns; a MergeTree
-- with a partition and a sorting key, a ReplacingMergeTree, a view, a materialized view into a
-- SummingMergeTree, a dictionary, a SQL function, and sightings enough for the row limit, paging and a
-- progress bar that moves (2 million rows).

DROP DATABASE IF EXISTS capy_lab;
DROP DATABASE IF EXISTS capy_sanctuary;
DROP FUNCTION IF EXISTS capy_kg_to_lb;
CREATE DATABASE capy_sanctuary;
CREATE DATABASE capy_lab;

CREATE TABLE capy_sanctuary.habitats
(
    id        UInt16,
    name      String,
    biome     LowCardinality(String),
    has_pool  Bool DEFAULT false
)
ENGINE = MergeTree
ORDER BY id;

INSERT INTO capy_sanctuary.habitats VALUES
    (1, 'Hot Spring Terrace', 'wetland', true),
    (2, 'Reed Marsh', 'wetland', true),
    (3, 'Orchard Meadow', 'grassland', false),
    (4, 'River Bend', 'riverbank', true),
    (5, 'Quiet Grove', 'forest', false);

CREATE TABLE capy_sanctuary.capybaras
(
    id          UInt64,
    name        String,
    habitat_id  UInt16,
    mood        Enum8('sleepy' = 1, 'hungry' = 2, 'zoomies' = 3, 'zen' = 4),
    weight_kg   Decimal(18, 4),
    nickname    Nullable(String),
    tags        Array(String),
    traits      Map(String, String),
    best_spot   Tuple(lat Float64, lon Float64),
    tag_id      UUID,
    born_at     DateTime64(3, 'UTC'),
    version     UInt32
)
ENGINE = ReplacingMergeTree(version)
ORDER BY id;

-- ids past 2^53: a float would round 18446744073709551615 and 9007199254740993
INSERT INTO capy_sanctuary.capybaras VALUES
    (9007199254740993, 'Mochi', 1, 'zen', 48.1250, 'Mo', ['founder', 'calm'], {'diet': 'grass', 'swims': 'yes'}, (-23.5505, -46.6333), '6f1c2a40-1b7e-4c55-9a3e-0d2f6c1e9b01', '2019-03-14 06:30:00.125', 1),
    (18446744073709551615, 'Biscuit', 2, 'hungry', 51.0001, NULL, ['bold'], {'diet': 'melon'}, (-34.6037, -58.3816), '0b6a7f2e-5d3c-4e1b-8a9f-2c4d6e8f0a12', '2020-07-02 11:05:42.000', 1),
    (1001, 'Yuzu', 1, 'sleepy', 44.7500, 'Yu', [], {}, (4.711, -74.0721), 'c3d4e5f6-0718-4293-a4b5-c6d7e8f90123', '2021-11-30 22:10:00.500', 1),
    (1002, 'Pebble', 3, 'zoomies', 39.9000, NULL, ['young', 'fast'], {'diet': 'hay'}, (-12.0464, -77.0428), 'a1b2c3d4-e5f6-4071-8293-a4b5c6d7e8f9', '2023-01-09 08:00:00.000', 1),
    (1003, 'Clementine', 4, 'zen', 55.2000, 'Clem', ['elder'], {'diet': 'grass', 'note': 'likes oranges on her head'}, (-15.7939, -47.8828), 'f0e1d2c3-b4a5-4697-8879-6a5b4c3d2e1f', '2016-05-21 14:45:10.000', 1),
    (1003, 'Clementine', 4, 'sleepy', 55.6000, 'Clem', ['elder'], {'diet': 'grass', 'note': 'likes oranges on her head'}, (-15.7939, -47.8828), 'f0e1d2c3-b4a5-4697-8879-6a5b4c3d2e1f', '2016-05-21 14:45:10.000', 2);

-- sightings: enough rows that a scan shows progress, partitioned by month
CREATE TABLE capy_sanctuary.sightings
(
    at          DateTime,
    capybara_id UInt64,
    habitat_id  UInt16,
    activity    LowCardinality(String),
    duration_s  UInt32,
    temp_c      Float32
)
ENGINE = MergeTree
PARTITION BY toYYYYMM(at)
ORDER BY (habitat_id, at);

INSERT INTO capy_sanctuary.sightings
SELECT
    toDateTime('2026-06-01 00:00:00') + intDiv(number * 7, 3) AS at,
    [9007199254740993, 18446744073709551615, 1001, 1002, 1003][1 + number % 5] AS capybara_id,
    1 + number % 5 AS habitat_id,
    ['bathing', 'grazing', 'napping', 'zoomies', 'socialising'][1 + intHash32(number) % 5] AS activity,
    30 + intHash32(number + 1) % 1800 AS duration_s,
    18 + (intHash32(number + 2) % 200) / 10 AS temp_c
FROM numbers(2000000);

-- an activity summary the materialized view keeps up to date
CREATE TABLE capy_sanctuary.activity_daily
(
    day       Date,
    activity  LowCardinality(String),
    sightings UInt64,
    seconds   UInt64
)
ENGINE = SummingMergeTree
ORDER BY (day, activity);

CREATE MATERIALIZED VIEW capy_sanctuary.activity_daily_mv TO capy_sanctuary.activity_daily AS
SELECT toDate(at) AS day, activity, count() AS sightings, sum(duration_s) AS seconds
FROM capy_sanctuary.sightings
GROUP BY day, activity;

INSERT INTO capy_sanctuary.activity_daily
SELECT toDate(at), activity, count(), sum(duration_s) FROM capy_sanctuary.sightings GROUP BY toDate(at), activity;

CREATE VIEW capy_sanctuary.pool_habitats AS
SELECT id, name, biome FROM capy_sanctuary.habitats WHERE has_pool;

CREATE DICTIONARY capy_sanctuary.habitat_names
(
    id   UInt64,
    name String
)
PRIMARY KEY id
SOURCE(CLICKHOUSE(DB 'capy_sanctuary' TABLE 'habitats'))
LIFETIME(MIN 300 MAX 600)
LAYOUT(FLAT());

CREATE FUNCTION capy_kg_to_lb AS (kg) -> round(kg * 2.20462, 1);

-- capy_lab: a table with a skipping index, and an empty one
CREATE TABLE capy_lab.samples
(
    id         UInt32,
    capybara   String,
    kind       Enum8('blood' = 1, 'fur' = 2, 'stool' = 3),
    result     Nullable(Decimal(9, 3)),
    taken_at   DateTime,
    INDEX by_kind kind TYPE set(3) GRANULARITY 4
)
ENGINE = MergeTree
ORDER BY (taken_at, id);

INSERT INTO capy_lab.samples
SELECT number, ['Mochi', 'Biscuit', 'Yuzu', 'Pebble', 'Clementine'][1 + number % 5], 1 + number % 3,
       if(number % 7 = 0, NULL, toDecimal32(number % 1000 / 7, 3)), toDateTime('2026-01-01 08:00:00') + number * 3600
FROM numbers(500);

CREATE TABLE capy_lab.empty_trays
(
    id    UInt32,
    label String
)
ENGINE = MergeTree
ORDER BY id;
