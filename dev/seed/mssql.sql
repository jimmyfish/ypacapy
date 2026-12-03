-- ypacapy dummy data: SQL Server 2017+ (and Azure SQL Database)
--
--   sqlcmd -S localhost -U sa -P '<password>' -C -i dev/seed/mssql.sql
--
-- No local server? (the image is amd64 only; on Apple silicon it runs under Rosetta)
--   docker run -d --name capy-mssql --platform linux/amd64 -p 127.0.0.1:1433:1433 \
--     -e ACCEPT_EULA=Y -e 'MSSQL_SA_PASSWORD=<pw>' mcr.microsoft.com/mssql/server:2022-latest
--   docker exec -i capy-mssql /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -P '<pw>' -C < dev/seed/mssql.sql
--
-- The container's certificate is self-signed: in ypacapy set Encrypt to "on, don't check the certificate".
-- Safe to re-run: it drops and rebuilds the database capy, and nothing outside it.

set nocount on;
go

if db_id('capy') is not null
begin
  alter database capy set single_user with rollback immediate;
  drop database capy;
end
go
create database capy;
go
use capy;
go
create schema sanctuary;
go
create schema shop;
go
create schema lab;
go

-- ─────────────────────────────── sanctuary ───────────────────────────────

create table sanctuary.habitats (
  id        int identity primary key,
  name      nvarchar(60) not null unique,
  biome     varchar(20) not null check (biome in ('wetland', 'river', 'savanna', 'forest')),
  area_m2   decimal(10, 2) not null,
  has_pool  bit not null default 0,
  opened_on date not null
);
insert into sanctuary.habitats (name, biome, area_m2, has_pool, opened_on) values
  (N'Mud Spa', 'wetland', 1250.50, 1, '2019-03-14'),
  (N'Lazy River', 'river', 3400.00, 1, '2019-06-01'),
  (N'Grass Flats', 'savanna', 5200.75, 0, '2020-01-20'),
  (N'Bamboo Grove', 'forest', 980.25, 0, '2021-09-09');

create table sanctuary.capybaras (
  id            int identity primary key,
  tag           uniqueidentifier not null default newid(),
  name          nvarchar(60) not null,
  habitat_id    int not null references sanctuary.habitats (id),
  mother_id     int null references sanctuary.capybaras (id),
  born_on       date not null,
  weight_kg     decimal(5, 2) null,
  is_vaccinated bit null,
  mood          varchar(10) not null default 'chill',
  last_nap_at   datetime2(3) null,
  photo         varbinary(max) null,
  bio           nvarchar(max) null
);
create index ix_capybaras_habitat on sanctuary.capybaras (habitat_id, born_on desc);
insert into sanctuary.capybaras (name, habitat_id, mother_id, born_on, weight_kg, is_vaccinated, mood, last_nap_at, photo, bio) values
  (N'Bubbles', 1, null, '2018-04-02', 52.40, 1, 'chill', '2026-12-01T13:05:00.250', 0x89504E470D0A1A0A, N'Founding member. Loves oranges.'),
  (N'Pudding', 1, 1, '2020-07-19', 48.10, 0, 'sleepy', '2026-12-02T09:30:00', null, null),
  (N'Mochi', 2, 1, '2021-02-11', 44.75, null, 'hungry', null, null, N'Can''t stand rain. Ironic.'),
  (N'Taro', 2, null, '2019-11-30', 55.00, 1, 'zoomies', '2026-11-30T22:10:00.5', null, N'多言語 test: 水豚 🦫'),
  (N'Kiwi', 3, 3, '2023-05-05', 30.20, 1, 'grumpy', null, null, null),
  (N'Biscuit', 4, null, '2017-08-23', 58.90, 0, 'chill', '2026-12-03T06:00:00', null, N'Oldest resident');

create table sanctuary.capybara_profiles (
  capybara_id int primary key references sanctuary.capybaras (id),
  favourite_food nvarchar(40) not null,
  shy bit not null default 0
);
insert into sanctuary.capybara_profiles values (1, N'orange', 0), (2, N'watermelon', 1), (4, N'grass', 0);

create table sanctuary.keepers (
  id    int identity primary key,
  name  nvarchar(60) not null,
  email varchar(120) not null unique,
  note  nvarchar(400) null
);
insert into sanctuary.keepers (name, email, note) values
  (N'Hana', 'hana@capy.example', N'Morning shift' + char(10) + N'Tabs:' + char(9) + N'here'),
  (N'Diego', 'diego@capy.example', null),
  (N'Ama', 'ama@capy.example', N'Vet on call');

create table sanctuary.capybara_keepers (
  capybara_id int not null references sanctuary.capybaras (id),
  keeper_id   int not null references sanctuary.keepers (id),
  since       date not null,
  primary key (capybara_id, keeper_id)
);
insert into sanctuary.capybara_keepers values (1, 1, '2019-03-14'), (2, 1, '2020-07-19'), (3, 2, '2021-02-11'), (4, 3, '2020-01-01'), (5, 2, '2023-05-05');

create table sanctuary.feedings (
  id          int identity primary key,
  capybara_id int not null references sanctuary.capybaras (id),
  food        varchar(20) not null,
  grams       int not null,
  fed_at      datetime not null,
  finished    bit not null
);
with n as (select top (5000) row_number() over (order by (select null)) as i from sys.all_objects a cross join sys.all_objects b)
insert into sanctuary.feedings (capybara_id, food, grams, fed_at, finished)
select 1 + i % 6, choose(1 + i % 4, 'grass', 'orange', 'watermelon', 'hay'), 200 + (i * 37) % 900, dateadd(minute, -i * 47, '2026-12-03T08:00:00'), case when i % 5 = 0 then 0 else 1 end
from n;
go

create view sanctuary.v_capybara_summary as
select c.id, c.name, h.name as habitat, c.mood, (select count(*) from sanctuary.feedings f where f.capybara_id = c.id) as feedings
from sanctuary.capybaras c join sanctuary.habitats h on h.id = c.habitat_id;
go

create function sanctuary.capy_age (@born date) returns int as
begin
  return datediff(year, @born, getdate());
end
go

-- three result sets, a PRINT and row counts: the console's Result 1 / 2 / 3 and Messages
create procedure sanctuary.capy_report @capybara_id int = 1 as
begin
  print N'Report for capybara ' + cast(@capybara_id as nvarchar(10));
  select id, name, mood, sanctuary.capy_age(born_on) as age from sanctuary.capybaras where id = @capybara_id;
  select top (5) food, grams, fed_at from sanctuary.feedings where capybara_id = @capybara_id order by fed_at desc;
  select k.name, ck.since from sanctuary.capybara_keepers ck join sanctuary.keepers k on k.id = ck.keeper_id where ck.capybara_id = @capybara_id;
end
go

-- ─────────────────────────────── shop ───────────────────────────────

create table shop.customers (
  id    int identity primary key,
  name  nvarchar(80) not null,
  email varchar(120) not null unique,
  since datetimeoffset(0) not null default sysdatetimeoffset()
);
insert into shop.customers (name, email, since) values
  (N'Ana Souza', 'ana@example.com', '2025-01-10 10:00:00 -03:00'),
  (N'Kenji Ito', 'kenji@example.com', '2025-06-02 18:30:00 +09:00'),
  (N'Lea Martin', 'lea@example.com', '2026-02-14 09:15:00 +01:00');

create table shop.products (
  sku   varchar(20) primary key,
  name  nvarchar(80) not null,
  price money not null,
  stock smallint not null
);
insert into shop.products values ('PLUSH-S', N'Capybara plush, small', 12.50, 40), ('PLUSH-L', N'Capybara plush, large', 29.90, 12), ('MUG', N'Capy mug', 9.00, 0), ('HAT', N'Orange hat', 15.00, 25);

create table shop.orders (
  id          int identity primary key,
  customer_id int not null references shop.customers (id),
  placed_at   datetime2 not null,
  status      varchar(12) not null default 'open'
);
insert into shop.orders (customer_id, placed_at, status) values (1, '2026-11-01T10:00:00', 'paid'), (2, '2026-11-15T12:30:00', 'open'), (1, '2026-12-01T08:45:12.1234567', 'open');

create table shop.order_items (
  order_id int not null references shop.orders (id) on delete cascade,
  sku      varchar(20) not null references shop.products (sku),
  qty      tinyint not null,
  primary key (order_id, sku)
);
insert into shop.order_items values (1, 'PLUSH-S', 2), (1, 'HAT', 1), (2, 'PLUSH-L', 1), (3, 'MUG', 4);

-- cross-schema: shop -> sanctuary (the diagram draws it dashed)
create table shop.adoptions (
  id          int identity primary key,
  customer_id int not null references shop.customers (id),
  capybara_id int not null references sanctuary.capybaras (id),
  adopted_on  date not null,
  constraint uq_adoptions_capybara unique (capybara_id)
);
insert into shop.adoptions (customer_id, capybara_id, adopted_on) values (1, 2, '2026-01-05'), (3, 5, '2026-03-20');
go

create view shop.v_order_totals as
select o.id, o.placed_at, sum(i.qty * p.price) as total
from shop.orders o join shop.order_items i on i.order_id = o.id join shop.products p on p.sku = i.sku
group by o.id, o.placed_at;
go

-- ─────────────────────────────── lab ───────────────────────────────

create table lab.events (
  id      bigint identity primary key,
  kind    varchar(12) not null,
  at      datetime2(0) not null,
  payload nvarchar(200) null
);
with n as (select top (20000) row_number() over (order by (select null)) as i from sys.all_objects a cross join sys.all_objects b)
insert into lab.events (kind, at, payload)
select choose(1 + i % 5, 'nap', 'snack', 'swim', 'zoomies', 'nap'), dateadd(second, -i * 90, '2026-12-03T08:00:00'), case when i % 7 = 0 then null else N'event ' + cast(i as nvarchar(10)) end
from n;

create table lab.scratch (
  id    int primary key,
  label nvarchar(40) not null,
  n     int not null default 0
);
insert into lab.scratch (id, label, n) select top (50) row_number() over (order by (select null)), N'row ' + cast(row_number() over (order by (select null)) as nvarchar(10)), 0 from sys.all_objects;

-- one column per type the grid reads
create table lab.type_zoo (
  label     varchar(20) primary key,
  c_bit     bit null,
  c_tinyint tinyint null,
  c_small   smallint null,
  c_int     int null,
  c_big     bigint null,
  c_dec     decimal(18, 4) null,
  c_num     numeric(38, 10) null,
  c_money   money null,
  c_smoney  smallmoney null,
  c_real    real null,
  c_float   float null,
  c_date    date null,
  c_time    time(3) null,
  c_dt      datetime null,
  c_sdt     smalldatetime null,
  c_dt2     datetime2 null,
  c_dto     datetimeoffset null,
  c_char    char(5) null,
  c_varchar varchar(50) null,
  c_nchar   nchar(5) null,
  c_nvar    nvarchar(max) null,
  c_bin     binary(4) null,
  c_varbin  varbinary(max) null,
  c_guid    uniqueidentifier null,
  c_xml     xml null
);
insert into lab.type_zoo values
  ('typical', 1, 7, 300, 42, 9000000000, 1234.5678, 3.1415926535, 19.99, 4.50, 1.5, 2.718281828, '2026-12-03', '13:45:10.123', '2026-12-03T13:45:10.997', '2026-12-03T13:45:00', '2026-12-03T13:45:10.1234567', '2026-12-03T13:45:10.1234567+07:00', 'ab', 'plain', N'ñö', N'Ünïcödé 🦫', 0xDEADBEEF, 0x00FF, '6F9619FF-8B86-D011-B42D-00C04FC964FF', N'<capy name="Bubbles"><mood>chill</mood></capy>'),
  ('falsy', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, '0001-01-01', '00:00:00', '1753-01-01', '1900-01-01', '0001-01-01', '0001-01-01T00:00:00+00:00', '', '', N'', N'', 0x00000000, 0x, '00000000-0000-0000-0000-000000000000', N'<a/>'),
  ('extreme', 1, 255, 32767, 2147483647, 9223372036854775807, 99999999999999.9999, 9999999999999999999999999999.9999999999, 922337203685477.5807, 214748.3647, 3.4e38, 1.79e308, '9999-12-31', '23:59:59.999', '9999-12-31T23:59:59.997', '2079-06-06T23:59:00', '9999-12-31T23:59:59.9999999', '9999-12-31T23:59:59.9999999+14:00', 'zzzzz', replicate('x', 50), N'ωωωωω', replicate(N'long ', 2000), 0xFFFFFFFF, cast(replicate(cast(0xAB as varbinary(max)), 70000) as varbinary(max)), newid(), null),
  ('negative', null, null, -32768, -2147483648, -9223372036854775808, -1.0001, -0.0000000001, -922337203685477.5808, -214748.3648, -1.5, -2.5e-300, null, null, null, null, null, '2026-01-01T00:00:00-12:00', null, null, null, null, null, null, null, null),
  ('nulls', null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null);

create table lab.no_pk (label nvarchar(20), n int);
insert into lab.no_pk values (N'a', 1), (N'a', 1), (N'b', 2);

create table lab.empty_table (id int primary key, note nvarchar(20));

create table lab.alter_me (
  id          int identity primary key,
  legacy_name varchar(40) not null,
  maybe_null  int null,
  indexed_col int null,
  habitat_id  int null references sanctuary.habitats (id),
  status      varchar(12) not null default 'pending',
  created_at  datetime2 not null default sysdatetime()
);
create index ix_alter_me_indexed on lab.alter_me (indexed_col);
insert into lab.alter_me (legacy_name, maybe_null, indexed_col, habitat_id) values ('one', 1, 10, 1), ('two', null, 20, 2), ('three', 3, null, null);
go

-- Cancel and the statement timeout: exec lab.nap 60
create procedure lab.nap @seconds int = 60 as
begin
  declare @until datetime2 = dateadd(second, @seconds, sysdatetime());
  print N'Napping until ' + convert(nvarchar(30), @until, 121);
  while sysdatetime() < @until waitfor delay '00:00:01';
  select N'awake' as capybara;
end
go

create procedure lab.reset_scratch as
begin
  if object_id('lab.scratch') is not null drop table lab.scratch;
  create table lab.scratch (id int primary key, label nvarchar(40) not null, n int not null default 0);
  insert into lab.scratch (id, label, n) select top (50) row_number() over (order by (select null)), N'row ' + cast(row_number() over (order by (select null)) as nvarchar(10)), 0 from sys.all_objects;
  print N'lab.scratch is back: 50 rows';
end
go

-- the tree's estimates come from sys.partitions: keep them current
update statistics lab.events;
update statistics sanctuary.feedings;
print N'capy is ready: schemas sanctuary, shop, lab';
go
