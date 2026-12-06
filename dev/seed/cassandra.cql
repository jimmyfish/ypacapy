-- ypacapy dummy data for Cassandra 4.1+ / 5.0 (and ScyllaDB): keyspaces capy_sanctuary and capy_lab.
-- Safe to re-run: it drops and rebuilds only these two keyspaces.
-- cqlsh -u cassandra -p cassandra -f dev/seed/cassandra.cql

drop keyspace if exists capy_sanctuary;
drop keyspace if exists capy_lab;

create keyspace capy_sanctuary with replication = {'class': 'SimpleStrategy', 'replication_factor': 1};
create keyspace capy_lab with replication = {'class': 'SimpleStrategy', 'replication_factor': 1};

use capy_sanctuary;

create type location (pond text, lat double, lon double);

-- one row per capybara
create table capybaras (
  id uuid primary key,
  name text,
  born date,
  weight_kg decimal,
  mood text,
  likes set<text>,
  measured map<text, decimal>,
  home frozen<location>
);
create index capybaras_mood on capybaras (mood);

-- every sighting of one capybara in one partition, newest first; the keeper is the partition's own (static)
create table sightings_by_capy (
  capy_id uuid,
  seen_at timestamp,
  sighting_id timeuuid,
  keeper text static,
  pond text,
  doing text,
  took duration,
  notes list<text>,
  primary key ((capy_id), seen_at, sighting_id)
) with clustering order by (seen_at desc, sighting_id asc);

-- counters live in tables of their own
create table snack_counts (capy_id uuid, snack text, eaten counter, primary key ((capy_id), snack));

insert into capybaras (id, name, born, weight_kg, mood, likes, measured, home) values (5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21, 'Kapi', '2021-03-14', 48.50, 'calm', {'watermelon', 'baths'}, {'length_cm': 121.5, 'height_cm': 54.0}, {pond: 'North pond', lat: -6.2615, lon: 106.8106});
insert into capybaras (id, name, born, weight_kg, mood, likes, measured, home) values (0f7e2a91-6c44-4d1b-9e3a-2b8d5c7f1a06, 'Bubu', '2019-11-02', 61.20, 'sleepy', {'naps', 'corn'}, {'length_cm': 130.0}, {pond: 'North pond', lat: -6.2615, lon: 106.8106});
insert into capybaras (id, name, born, weight_kg, mood, likes, measured, home) values (a41c9d27-58e3-4b6f-8c12-7e9f0d3b2a54, 'Mochi', '2023-06-30', 32.75, 'curious', {'melon'}, {'length_cm': 98.2}, {pond: 'Lily pond', lat: -6.9175, lon: 107.6191});
insert into capybaras (id, name, born, weight_kg, mood, likes, measured, home) values (c8d05e13-2f7a-4e91-b6c4-1a3e9f8d7b20, 'Tapioca', '2020-01-21', 55.10, 'calm', {'baths', 'grass', 'friends'}, {}, {pond: 'Lily pond', lat: -6.9175, lon: 107.6191});
insert into capybaras (id, name, born, weight_kg, mood, likes, measured, home) values (7d2e94b0-1c3f-4a8e-9f60-5b4c3d2e1f00, 'Pebble', '2024-02-09', 18.40, 'playful', {'running'}, {'length_cm': 74.0}, null);

-- Kapi: 24 sightings, enough for two pages at a row limit of 20
insert into sightings_by_capy (capy_id, keeper, seen_at, sighting_id, pond, doing, took, notes) values (5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21, 'Ayu', '2026-12-05 07:08:31+0000', now(), 'North pond', 'swimming', 25m, ['with Bubu']);
insert into sightings_by_capy (capy_id, seen_at, sighting_id, pond, doing, took, notes) values (5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21, '2026-12-05 05:40:02+0000', now(), 'North pond', 'eating', 12m, ['watermelon']);
insert into sightings_by_capy (capy_id, seen_at, sighting_id, pond, doing, took) values (5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21, '2026-12-04 18:22:10+0000', now(), 'North pond', 'sleeping', 2h);
insert into sightings_by_capy (capy_id, seen_at, sighting_id, pond, doing, took) values (5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21, '2026-12-04 15:01:44+0000', now(), 'Lily pond', 'visiting', 40m);
insert into sightings_by_capy (capy_id, seen_at, sighting_id, pond, doing, took) values (5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21, '2026-12-04 09:12:00+0000', now(), 'North pond', 'grooming', 15m);
insert into sightings_by_capy (capy_id, seen_at, sighting_id, pond, doing, took) values (5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21, '2026-12-03 19:30:00+0000', now(), 'North pond', 'sleeping', 3h);
insert into sightings_by_capy (capy_id, seen_at, sighting_id, pond, doing, took) values (5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21, '2026-12-03 13:05:00+0000', now(), 'North pond', 'swimming', 30m);
insert into sightings_by_capy (capy_id, seen_at, sighting_id, pond, doing, took) values (5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21, '2026-12-03 08:45:00+0000', now(), 'North pond', 'eating', 10m);
insert into sightings_by_capy (capy_id, seen_at, sighting_id, pond, doing, took) values (5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21, '2026-12-02 20:10:00+0000', now(), 'North pond', 'sleeping', 4h);
insert into sightings_by_capy (capy_id, seen_at, sighting_id, pond, doing, took) values (5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21, '2026-12-02 16:00:00+0000', now(), 'Lily pond', 'visiting', 1h);
insert into sightings_by_capy (capy_id, seen_at, sighting_id, pond, doing, took) values (5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21, '2026-12-02 11:30:00+0000', now(), 'North pond', 'swimming', 20m);
insert into sightings_by_capy (capy_id, seen_at, sighting_id, pond, doing, took) values (5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21, '2026-12-02 07:15:00+0000', now(), 'North pond', 'eating', 15m);
insert into sightings_by_capy (capy_id, seen_at, sighting_id, pond, doing, took) values (5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21, '2026-12-01 21:00:00+0000', now(), 'North pond', 'sleeping', 5h);
insert into sightings_by_capy (capy_id, seen_at, sighting_id, pond, doing, took) values (5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21, '2026-12-01 17:20:00+0000', now(), 'North pond', 'grooming', 10m);
insert into sightings_by_capy (capy_id, seen_at, sighting_id, pond, doing, took) values (5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21, '2026-12-01 12:40:00+0000', now(), 'North pond', 'swimming', 35m);
insert into sightings_by_capy (capy_id, seen_at, sighting_id, pond, doing, took) values (5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21, '2026-12-01 08:05:00+0000', now(), 'North pond', 'eating', 12m);
insert into sightings_by_capy (capy_id, seen_at, sighting_id, pond, doing, took) values (5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21, '2026-11-30 22:30:00+0000', now(), 'North pond', 'sleeping', 6h);
insert into sightings_by_capy (capy_id, seen_at, sighting_id, pond, doing, took) values (5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21, '2026-11-30 18:00:00+0000', now(), 'Lily pond', 'visiting', 50m);
insert into sightings_by_capy (capy_id, seen_at, sighting_id, pond, doing, took) values (5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21, '2026-11-30 14:15:00+0000', now(), 'North pond', 'swimming', 25m);
insert into sightings_by_capy (capy_id, seen_at, sighting_id, pond, doing, took) values (5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21, '2026-11-30 09:00:00+0000', now(), 'North pond', 'eating', 14m);
insert into sightings_by_capy (capy_id, seen_at, sighting_id, pond, doing, took) values (5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21, '2026-11-29 20:45:00+0000', now(), 'North pond', 'sleeping', 4h);
insert into sightings_by_capy (capy_id, seen_at, sighting_id, pond, doing, took) values (5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21, '2026-11-29 15:30:00+0000', now(), 'North pond', 'grooming', 8m);
insert into sightings_by_capy (capy_id, seen_at, sighting_id, pond, doing, took) values (5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21, '2026-11-29 10:10:00+0000', now(), 'North pond', 'swimming', 30m);
insert into sightings_by_capy (capy_id, seen_at, sighting_id, pond, doing, took) values (5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21, '2026-11-29 06:55:00+0000', now(), 'North pond', 'eating', 11m);
-- the others: a few each
insert into sightings_by_capy (capy_id, keeper, seen_at, sighting_id, pond, doing, took) values (0f7e2a91-6c44-4d1b-9e3a-2b8d5c7f1a06, 'Dewi', '2026-12-05 06:00:00+0000', now(), 'North pond', 'sleeping', 3h);
insert into sightings_by_capy (capy_id, seen_at, sighting_id, pond, doing, took) values (0f7e2a91-6c44-4d1b-9e3a-2b8d5c7f1a06, '2026-12-04 12:00:00+0000', now(), 'North pond', 'swimming', 20m);
insert into sightings_by_capy (capy_id, keeper, seen_at, sighting_id, pond, doing, took) values (a41c9d27-58e3-4b6f-8c12-7e9f0d3b2a54, 'Ayu', '2026-12-05 08:30:00+0000', now(), 'Lily pond', 'exploring', 45m);
insert into sightings_by_capy (capy_id, keeper, seen_at, sighting_id, pond, doing, took) values (c8d05e13-2f7a-4e91-b6c4-1a3e9f8d7b20, 'Dewi', '2026-12-04 10:00:00+0000', now(), 'Lily pond', 'bathing', 1h);

update snack_counts set eaten = eaten + 42 where capy_id = 5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21 and snack = 'watermelon';
update snack_counts set eaten = eaten + 17 where capy_id = 5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21 and snack = 'corn';
update snack_counts set eaten = eaten + 63 where capy_id = 0f7e2a91-6c44-4d1b-9e3a-2b8d5c7f1a06 and snack = 'corn';

use capy_lab;

-- a reading per sensor per day bucket, a wide partition with a tuple and a blob
create table readings (
  sensor text,
  day date,
  at timestamp,
  temp_c float,
  ph decimal,
  raw blob,
  calibrated tuple<int, text>,
  primary key ((sensor, day), at)
) with clustering order by (at desc);

insert into readings (sensor, day, at, temp_c, ph, raw, calibrated) values ('pond-north-1', '2026-12-05', '2026-12-05 07:00:00+0000', 27.4, 7.12, 0xcafe01, (3, 'Ayu'));
insert into readings (sensor, day, at, temp_c, ph, raw, calibrated) values ('pond-north-1', '2026-12-05', '2026-12-05 06:00:00+0000', 26.9, 7.10, 0xcafe02, (3, 'Ayu'));
insert into readings (sensor, day, at, temp_c, ph, raw, calibrated) values ('pond-lily-1', '2026-12-05', '2026-12-05 07:00:00+0000', 28.1, 6.98, 0xbeef01, (1, 'Dewi'));
