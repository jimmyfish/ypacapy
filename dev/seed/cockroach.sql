-- ypacapy dummy data: CockroachDB 24.1+
--
--   cockroach sql --insecure -e 'create database if not exists capy'
--   psql "postgresql://root@localhost:26257/capy?sslmode=disable" -f dev/seed/cockroach.sql
--
-- Safe to re-run: it drops and rebuilds the schemas sanctuary and shop. Schema changes run one at a time,
-- outside a transaction, since CockroachDB runs them as jobs.
--
-- What it covers: unique_rowid() ids past 2^53 (the grid must keep every digit), uuid keys, an enum, arrays,
-- jsonb, a table without a primary key (its hidden rowid), foreign keys across schemas for the diagram, a
-- descending index, a view, a SQL function, and orders enough for the row limit and paging.

\set ON_ERROR_STOP on

DROP SCHEMA IF EXISTS shop CASCADE;
DROP SCHEMA IF EXISTS sanctuary CASCADE;
DROP TYPE IF EXISTS public.capy_mood;
CREATE SCHEMA sanctuary;
CREATE SCHEMA shop;
CREATE TYPE public.capy_mood AS ENUM ('sleepy', 'hungry', 'zoomies', 'zen');

CREATE TABLE sanctuary.habitats (
  id        int8 PRIMARY KEY,
  name      string NOT NULL UNIQUE,
  biome     string NOT NULL,
  has_pool  bool NOT NULL DEFAULT false
);

CREATE TABLE sanctuary.capybaras (
  id          int8 PRIMARY KEY DEFAULT unique_rowid(),
  name        string NOT NULL,
  habitat_id  int8 NOT NULL REFERENCES sanctuary.habitats (id),
  mood        public.capy_mood NOT NULL DEFAULT 'zen',
  weight_kg   decimal(5,1),
  tags        string[] NOT NULL DEFAULT ARRAY[],
  profile     jsonb,
  born_on     date,
  INDEX capybaras_by_weight (weight_kg DESC)
);

-- no primary key: CockroachDB adds a hidden rowid column
CREATE TABLE sanctuary.sightings (
  capybara_id int8 REFERENCES sanctuary.capybaras (id) ON DELETE CASCADE,
  seen_at     timestamptz NOT NULL DEFAULT now(),
  note        string
);

CREATE TABLE shop.customers (
  id     int8 PRIMARY KEY DEFAULT unique_rowid(),
  email  string NOT NULL UNIQUE,
  name   string NOT NULL,
  adopted_capybara_id int8 REFERENCES sanctuary.capybaras (id)
);

CREATE TABLE shop.products (
  sku    string PRIMARY KEY,
  name   string NOT NULL,
  price  decimal(12,2) NOT NULL,
  stock  int8 NOT NULL DEFAULT 0
);

CREATE TABLE shop.orders (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id  int8 NOT NULL REFERENCES shop.customers (id) ON DELETE CASCADE,
  status       string NOT NULL DEFAULT 'paid',
  total        decimal(14,2) NOT NULL,
  ship_to      jsonb,
  created_at   timestamptz NOT NULL DEFAULT now(),
  INDEX orders_by_customer (customer_id, created_at DESC)
);

CREATE TABLE shop.order_items (
  order_id  uuid NOT NULL REFERENCES shop.orders (id) ON DELETE CASCADE,
  sku       string NOT NULL REFERENCES shop.products (sku),
  qty       int8 NOT NULL CHECK (qty > 0),
  PRIMARY KEY (order_id, sku)
);

INSERT INTO sanctuary.habitats VALUES
  (1, 'Riverbank', 'wetland', true), (2, 'Orange grove', 'orchard', false), (3, 'Hot spring', 'spring', true);

INSERT INTO sanctuary.capybaras (name, habitat_id, mood, weight_kg, tags, profile, born_on)
SELECT
  (ARRAY['Rina','Bubu','Kopi','Mochi','Tahu','Nori','Pisang','Gula','Kelapa','Jahe'])[1 + i % 10] || ' ' || i,
  1 + i % 3,
  (ARRAY['sleepy','hungry','zoomies','zen'])[1 + i % 4]::public.capy_mood,
  round(35 + (i * 37 % 300) / 10.0, 1),
  CASE i % 3 WHEN 0 THEN ARRAY['swimmer'] WHEN 1 THEN ARRAY['napper', 'orange thief'] ELSE ARRAY[] END,
  jsonb_build_object('fav_food', (ARRAY['grass','watermelon','corn','orange'])[1 + i % 4], 'bath_minutes', i % 40),
  date '2018-01-01' + (i * 53 % 2500)
FROM generate_series(1, 40) AS i;

INSERT INTO sanctuary.sightings (capybara_id, note)
SELECT id, 'by the water' FROM sanctuary.capybaras LIMIT 12;

INSERT INTO shop.products VALUES
  ('CAPY-PLUSH-L', 'Plush capybara, large', 129000, 40),
  ('CAPY-PLUSH-S', 'Plush capybara, small', 59000, 120),
  ('CAPY-MUG', 'Mug, capybara in a hot spring', 45000, 3),
  ('CAPY-TEE', 'T-shirt, "ok i pull up"', 99000, 0);

INSERT INTO shop.customers (email, name, adopted_capybara_id)
SELECT 'fan' || i || '@capy.id', 'Fan ' || i, CASE WHEN i % 4 = 0 THEN (SELECT min(id) FROM sanctuary.capybaras) END
FROM generate_series(1, 150) AS i;

INSERT INTO shop.orders (customer_id, status, total, ship_to, created_at)
SELECT c.id,
  (ARRAY['paid','shipped','packed','delivered','refunded'])[1 + (row_number() OVER (ORDER BY c.id))::int8 % 5],
  129000 * (1 + (row_number() OVER (ORDER BY c.id))::int8 % 3),
  jsonb_build_object('city', (ARRAY['Jakarta','Bandung','Surabaya','Medan','Denpasar'])[1 + (row_number() OVER (ORDER BY c.id))::int8 % 5]),
  now() - ((row_number() OVER (ORDER BY c.id))::int8 * interval '37 minutes')
FROM shop.customers c, generate_series(1, 2);

INSERT INTO shop.order_items (order_id, sku, qty)
SELECT id, 'CAPY-PLUSH-L', 1 FROM shop.orders;

CREATE VIEW shop.low_stock AS SELECT sku, name, stock FROM shop.products WHERE stock < 5;

CREATE FUNCTION shop.order_total(o uuid) RETURNS decimal LANGUAGE SQL AS $$
  SELECT total FROM shop.orders WHERE id = o
$$;

-- row estimates in the tree come from table statistics; collect them now instead of waiting for the automatic run
CREATE STATISTICS capybaras_stats FROM sanctuary.capybaras;
CREATE STATISTICS orders_stats FROM shop.orders;
CREATE STATISTICS customers_stats FROM shop.customers;
