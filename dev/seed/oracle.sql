-- ypacapy dummy data: Oracle Database 19c+ (written against gvenzl/oracle-free, 23ai Free)
--
-- The preview's ERP: user FINANCE (invoices, lines, payments, vendors and their notes, the general ledger, the
-- month-end preview, two views, a package, a procedure, a function, two sequences), plus HR and AUDIT with a few
-- tables each. Every user's password is capy.
--
-- Run as SYSTEM in the pluggable database, with sqlplus or SQLcl (sql):
--   docker run -d --name capy-oracle -p 1521:1521 -e ORACLE_PASSWORD=capy gvenzl/oracle-free:23-slim
--   docker exec -i capy-oracle sqlplus -s system/capy@FREEPDB1 < dev/seed/oracle.sql
--   sql system/capy@localhost:1521/FREEPDB1 @dev/seed/oracle.sql
--
-- Safe to re-run: it drops the users FINANCE, HR and AUDIT with everything they own (closing their sessions first),
-- then builds them again. Nothing else is touched.
--
-- Statistics: gathered on every table but FINANCE.MONTH_END_PREVIEW, whose statistics are deleted and locked, so the
-- tree shows no estimate for it. MONTH_END_PREVIEW has no primary key: the grid edits it by ROWID.
-- FINANCE may run alter system (ypacapy's Cancel is alter system cancel sql); HR may not, so Cancel on HR closes the
-- query's connection instead.

set define off
set serveroutput on
set feedback off
whenever sqlerror exit failure rollback

-- ---------- users ----------

declare
  in_use exception;
  pragma exception_init(in_use, -1940);
begin
  for s in (select sid, serial# as serial from v$session where username in ('FINANCE', 'HR', 'AUDIT')) loop
    begin
      execute immediate 'alter system kill session ''' || s.sid || ',' || s.serial || ''' immediate';
    exception
      when others then null;
    end;
  end loop;
  for u in (select username from dba_users where username in ('FINANCE', 'HR', 'AUDIT')) loop
    for attempt in 1 .. 10 loop
      begin
        execute immediate 'drop user "' || u.username || '" cascade';
        exit;
      exception
        when in_use then
          if attempt = 10 then
            raise;
          end if;
          dbms_session.sleep(1);
      end;
    end loop;
  end loop;
end;
/

create user finance identified by capy default tablespace users quota unlimited on users;
create user hr identified by capy default tablespace users quota unlimited on users;
-- AUDIT is a reserved word: the user's name is always quoted
create user "AUDIT" identified by capy default tablespace users quota unlimited on users;

grant create session, create table, create view, create procedure, create sequence, create trigger, create synonym to finance;
grant alter system to finance;
grant create session, create table, create view, create procedure to hr;
grant create session, create table to "AUDIT";

-- Cancel looks up the running session's serial#; SYSTEM can't always grant this (run it as SYS if it's skipped)
begin
  execute immediate 'grant select on sys.v_$session to finance';
exception
  when others then
    dbms_output.put_line('Skipped: grant select on v$session to FINANCE (' || sqlerrm || ')');
end;
/

-- ---------- FINANCE ----------

alter session set current_schema = finance;

create sequence invoices_seq start with 100000 increment by 1 cache 20;
create sequence payments_seq start with 500000 increment by 1 cache 20;

create table vendors (
  id          number(10) constraint vendors_pk primary key,
  name        varchar2(120) not null,
  country     char(2) default 'ID' not null,
  email       varchar2(200),
  created_at  timestamp(6) default systimestamp not null
);

create table invoices (
  id           number(10) default invoices_seq.nextval constraint invoices_pk primary key,
  invoice_no   varchar2(20) not null constraint invoices_no_uq unique,
  vendor_id    number(10) not null constraint invoices_vendor_fk references vendors (id),
  amount       number(14,2) not null,
  currency     char(3) default 'IDR' not null,
  status       varchar2(10) default 'OPEN' not null constraint invoices_status_ck check (status in ('OPEN', 'PAID', 'OVERDUE', 'VOID')),
  issued_on    date not null,
  due_on       date not null,
  is_disputed  number(1) default 0 not null constraint invoices_disputed_ck check (is_disputed in (0, 1)),
  updated_at   timestamp(6) with time zone default systimestamp not null
);
create index invoices_vendor_ix on invoices (vendor_id, issued_on desc);
create index invoices_status_ix on invoices (status);

create table invoice_lines (
  invoice_id   number(10) not null constraint invoice_lines_invoice_fk references invoices (id) on delete cascade,
  line_no      number(3) not null,
  account      varchar2(10) not null,
  description  varchar2(200),
  quantity     number(10,3) default 1 not null,
  unit_price   number(14,4) not null,
  constraint invoice_lines_pk primary key (invoice_id, line_no)
);

create table payments (
  id          number(10) default payments_seq.nextval constraint payments_pk primary key,
  invoice_id  number(10) not null constraint payments_invoice_fk references invoices (id),
  paid_on     date not null,
  amount      number(14,2) not null,
  method      varchar2(10) not null constraint payments_method_ck check (method in ('TRANSFER', 'CARD', 'CASH')),
  reference   varchar2(40)
);
create index payments_invoice_ix on payments (invoice_id);

create table vendor_notes (
  id             number(10) constraint vendor_notes_pk primary key,
  vendor_id      number(10) not null constraint vendor_notes_vendor_fk references vendors (id),
  note           clob,
  attachment_id  raw(16),
  credit_limit   number,
  created_at     timestamp(6) default systimestamp not null
);

create table gl_entries (
  id          number(12) constraint gl_entries_pk primary key,
  account     varchar2(10) not null,
  posted_on   date not null,
  debit       number(14,2) default 0 not null,
  credit      number(14,2) default 0 not null,
  invoice_id  number(10) constraint gl_entries_invoice_fk references invoices (id),
  memo        varchar2(200)
);
create index gl_entries_account_ix on gl_entries (account, posted_on);

-- no primary key: the grid edits it by ROWID; no statistics: the tree shows no estimate
create table month_end_preview (
  period   varchar2(7) not null,
  account  varchar2(10) not null,
  debit    number(14,2) default 0 not null,
  credit   number(14,2) default 0 not null
);

insert into vendors (id, name, country, email, created_at)
select 1100 + level - 1,
       case level
         when 1 then 'PT Kapibara Logistik'
         when 2 then 'Capy''s Freight'
         when 3 then to_char(unistr('Caf\00E9 Nusantara'))
         when 4 then 'Sungai Paper Co.'
         else 'Vendor ' || to_char(level, 'FM000')
       end,
       case mod(level, 4) when 0 then 'SG' when 3 then 'MY' else 'ID' end,
       case when mod(level, 6) = 0 then null else 'ap' || level || '@vendor.example' end,
       timestamp '2024-01-01 09:00:00' + numtodsinterval(level * 3, 'DAY')
from dual connect by level <= 40;

insert into invoices (id, invoice_no, vendor_id, amount, currency, status, issued_on, due_on, is_disputed, updated_at)
select level,
       'INV-' || to_char(2025 + trunc((level - 1) / 600)) || '-' || to_char(level, 'FM00000'),
       1100 + mod(level * 7, 40),
       250000 + mod(level * 7919, 9750000) + mod(level, 100) / 100,
       case when mod(level, 10) = 0 then 'USD' else 'IDR' end,
       case
         when mod(level, 9) = 0 then 'VOID'
         when level > 1150 then 'OPEN'
         when mod(level, 7) = 0 then 'OVERDUE'
         when mod(level, 3) = 0 then 'OPEN'
         else 'PAID'
       end,
       date '2025-01-01' + trunc((level - 1) * 0.58),
       date '2025-01-01' + trunc((level - 1) * 0.58) + 30,
       case when mod(level, 37) = 0 then 1 else 0 end,
       to_timestamp_tz('2026-12-01 08:00:00 +07:00', 'YYYY-MM-DD HH24:MI:SS TZH:TZM') - numtodsinterval(level * 37, 'MINUTE')
from dual connect by level <= 1200;

insert into invoice_lines (invoice_id, line_no, account, description, quantity, unit_price)
select i.id, l.n,
       case l.n when 1 then '5100' when 2 then '6200' else '7900' end,
       case l.n when 1 then 'Goods' when 2 then 'Freight' else 'Fees' end,
       l.n * 2,
       round(i.amount / (l.n * 2 * 3), 4)
from invoices i
cross join (select level as n from dual connect by level <= 3) l;

insert into payments (invoice_id, paid_on, amount, method, reference)
select id, due_on - mod(id, 20), amount,
       case mod(id, 3) when 0 then 'TRANSFER' when 1 then 'CARD' else 'CASH' end,
       case when mod(id, 3) = 0 then 'TRX' || to_char(id, 'FM0000000') end
from invoices
where status = 'PAID';

insert into vendor_notes (id, vendor_id, note, attachment_id, credit_limit, created_at)
values (9001, 1100, 'Agreed net 45 from January. Old invoices stay on net 30; see the email from 2026-10-14 attached.', hextoraw('3F2A9C1E8B474D0A9E612C5B7F0D4A18'), 250000000, timestamp '2026-10-14 09:12:44.418302');
insert into vendor_notes (id, vendor_id, note, attachment_id, credit_limit, created_at)
values (9002, 1107, 'Disputed INV-2026-04807: pallets arrived short by 12. Credit note promised, not received yet.', null, 75000.5, timestamp '2026-11-02 15:40:09.000117');
insert into vendor_notes (id, vendor_id, note, attachment_id, credit_limit, created_at)
values (9003, 1114, 'New bank account from 2026-12-01. Confirmed by phone with their finance lead before the change.', hextoraw('A71D04B65C2E4F938D1A6E0B3C9F2754'), 1200000, timestamp '2026-11-20 11:03:51.772910');
insert into vendor_notes (id, vendor_id, note, attachment_id, credit_limit, created_at)
values (9004, 1121, 'Freight paid in IDR. FX at the BI middle rate of the invoice date, per contract clause 7.2.', null, 18446744073709.551615, timestamp '2026-11-28 08:55:30.240006');
insert into vendor_notes (id, vendor_id, note, attachment_id, credit_limit, created_at)
values (9005, 1128, 'Moved to quarterly statements. They send one PDF a quarter; reconcile against INVOICE_LINES.', hextoraw('0C9E3B7A12D84F65B0A4E9D271C3F806'), null, timestamp '2026-12-03 16:21:07.905431');
-- a CLOB past 4,000 characters, and one with line breaks
insert into vendor_notes (id, vendor_id, note, attachment_id, credit_limit, created_at)
values (9006, 1102, to_clob(rpad('Long statement. ', 4000, 'Long statement. ')) || rpad('More lines. ', 4000, 'More lines. '), null, 0, timestamp '2026-12-04 10:00:00');
insert into vendor_notes (id, vendor_id, note, attachment_id, credit_limit, created_at)
values (9007, 1103, 'Line one' || chr(10) || 'Line two' || chr(10) || chr(9) || 'tabbed', null, -1.5, timestamp '2026-12-05 11:30:00');

insert into gl_entries (id, account, posted_on, debit, credit, invoice_id, memo)
select level,
       case mod(level, 8)
         when 0 then '1100' when 1 then '1200' when 2 then '2100' when 3 then '3000'
         when 4 then '4000' when 5 then '5100' when 6 then '6200' else '7900'
       end,
       date '2019-06-01' + mod(level * 13, 2740),
       case when mod(level, 2) = 0 then round(mod(level * 7919, 5000000) / 100, 2) else 0 end,
       case when mod(level, 2) = 1 then round(mod(level * 104729, 5000000) / 100, 2) else 0 end,
       case when mod(level, 5) = 0 then mod(level, 1200) + 1 end,
       'Batch ' || to_char(trunc(level / 100) + 1)
from dual connect by level <= 5000;

insert into month_end_preview (period, account, debit, credit) values ('2026-11', '1100', 0, 412880.4);
insert into month_end_preview (period, account, debit, credit) values ('2026-11', '2100', 286310.15, 0);
insert into month_end_preview (period, account, debit, credit) values ('2026-11', '4000', 0, 1184225);
insert into month_end_preview (period, account, debit, credit) values ('2026-11', '5100', 702440.6, 0);
insert into month_end_preview (period, account, debit, credit) values ('2026-11', '6200', 48210.25, 0);
insert into month_end_preview (period, account, debit, credit) values ('2026-11', '7900', 1320.8, 0);

commit;

create or replace view v_open_invoices as
select i.id, i.invoice_no, v.name as vendor, i.amount, i.currency, i.issued_on, i.due_on, i.is_disputed, i.updated_at
from invoices i
join vendors v on v.id = i.vendor_id
where i.status = 'OPEN';

create or replace view v_aging as
select i.vendor_id,
       sum(case when trunc(sysdate) - i.due_on <= 30 then i.amount else 0 end) as days_0_30,
       sum(case when trunc(sysdate) - i.due_on between 31 and 60 then i.amount else 0 end) as days_31_60,
       sum(case when trunc(sysdate) - i.due_on > 60 then i.amount else 0 end) as days_over_60
from invoices i
where i.status in ('OPEN', 'OVERDUE')
group by i.vendor_id;

create or replace package pkg_month_end as
  -- what closing a period (YYYY-MM) would post, into MONTH_END_PREVIEW, with a summary in DBMS_OUTPUT
  procedure preview_close(p_period in varchar2);
end pkg_month_end;
/

create or replace package body pkg_month_end as
  procedure preview_close(p_period in varchar2) is
    v_from date := to_date(p_period || '-01', 'YYYY-MM-DD');
    v_n    pls_integer;
  begin
    delete from month_end_preview where period = p_period;
    insert into month_end_preview (period, account, debit, credit)
    select p_period, account, sum(debit), sum(credit)
    from gl_entries
    where posted_on >= v_from and posted_on < add_months(v_from, 1)
    group by account;
    v_n := sql%rowcount;
    dbms_output.put_line('Period ' || p_period || ', as of ' || to_char(sysdate, 'YYYY-MM-DD HH24:MI'));
    dbms_output.put_line('Posting preview: ' || v_n || ' accounts, 0 warnings');
  end preview_close;
end pkg_month_end;
/

create or replace procedure rebuild_aging as
  v_n pls_integer;
begin
  -- open invoices more than 60 days past due become OVERDUE
  update invoices
  set status = 'OVERDUE', updated_at = systimestamp
  where status = 'OPEN' and due_on < trunc(sysdate) - 60;
  v_n := sql%rowcount;
  dbms_output.put_line(v_n || ' invoices now overdue');
end rebuild_aging;
/

create or replace function fn_net_amount(p_invoice_id in number) return number is
  v_amount number;
  v_paid   number;
begin
  select amount into v_amount from invoices where id = p_invoice_id;
  select nvl(sum(amount), 0) into v_paid from payments where invoice_id = p_invoice_id;
  return v_amount - v_paid;
exception
  when no_data_found then
    return null;
end fn_net_amount;
/

-- ---------- HR ----------

alter session set current_schema = hr;

create table departments (
  department_id    number(4) constraint departments_pk primary key,
  department_name  varchar2(30) not null,
  location         varchar2(30)
);

create table employees (
  employee_id    number(6) constraint employees_pk primary key,
  first_name     varchar2(20),
  last_name      varchar2(25) not null,
  email          varchar2(60) not null constraint employees_email_uq unique,
  hire_date      date not null,
  salary         number(10,2),
  department_id  number(4) constraint employees_dept_fk references departments (department_id),
  manager_id     number(6) constraint employees_manager_fk references employees (employee_id)
);

insert into departments values (10, 'Finance', 'Jakarta');
insert into departments values (20, 'Procurement', 'Bandung');
insert into departments values (30, 'People', 'Jakarta');

insert into employees (employee_id, first_name, last_name, email, hire_date, salary, department_id, manager_id)
select 100 + level,
       'Staff' || level,
       'Member ' || to_char(level, 'FM00'),
       'staff' || level || '@shop.example',
       date '2022-01-03' + level * 37,
       8000000 + mod(level * 7919, 4000000),
       case mod(level, 3) when 0 then 10 when 1 then 20 else 30 end,
       case when level > 1 then 101 end
from dual connect by level <= 24;

commit;

-- ---------- AUDIT ----------

alter session set current_schema = "AUDIT";

create table events (
  id      number(12) generated always as identity constraint events_pk primary key,
  at      timestamp(6) with time zone default systimestamp not null,
  who     varchar2(128) not null,
  action  varchar2(30) not null,
  detail  varchar2(4000)
);

create table logins (
  id         number(12) generated by default as identity constraint logins_pk primary key,
  username   varchar2(128) not null,
  logged_at  timestamp(6) default systimestamp not null,
  ok         number(1) default 1 not null,
  client     varchar2(64)
);

insert into events (at, who, action, detail)
select to_timestamp_tz('2026-12-01 08:00:00 +07:00', 'YYYY-MM-DD HH24:MI:SS TZH:TZM') + numtodsinterval(level * 11, 'MINUTE'),
       case mod(level, 3) when 0 then 'FINANCE' when 1 then 'HR' else 'SYSTEM' end,
       case mod(level, 4) when 0 then 'UPDATE' when 1 then 'INSERT' when 2 then 'DELETE' else 'LOGIN' end,
       'Event ' || level
from dual connect by level <= 300;

insert into logins (username, logged_at, ok, client)
select case mod(level, 2) when 0 then 'FINANCE' else 'HR' end,
       timestamp '2026-12-01 07:00:00' + numtodsinterval(level * 29, 'MINUTE'),
       case when mod(level, 13) = 0 then 0 else 1 end,
       'ypacapy'
from dual connect by level <= 120;

commit;

alter session set current_schema = system;

-- ---------- grants across schemas ----------

grant select on finance.invoices to hr;
grant select on finance.v_open_invoices to hr;
grant insert on "AUDIT".events to finance;

-- ---------- statistics ----------

begin
  for t in (select table_name from dba_tables where owner = 'FINANCE' and table_name <> 'MONTH_END_PREVIEW') loop
    dbms_stats.gather_table_stats('FINANCE', t.table_name);
  end loop;
  dbms_stats.gather_schema_stats('HR');
  dbms_stats.gather_schema_stats('AUDIT');
  dbms_stats.delete_table_stats('FINANCE', 'MONTH_END_PREVIEW');
  dbms_stats.lock_table_stats('FINANCE', 'MONTH_END_PREVIEW');
end;
/

begin
  dbms_output.put_line('FINANCE, HR and AUDIT are ready (password capy)');
end;
/

exit
