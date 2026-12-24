-- Skema Pipbook versi Postgres (Supabase).
-- Jalankan sekali: node --env-file=.env.local scripts/migrate-to-pg.mjs

create table if not exists trades (
  id bigserial primary key,
  ticket text,
  account text,
  symbol text not null,
  direction text not null,
  volume double precision not null default 0,
  open_price double precision,
  close_price double precision,
  sl double precision,
  tp double precision,
  open_time text,
  close_time text not null,
  commission double precision not null default 0,
  swap double precision not null default 0,
  profit double precision not null default 0,
  setup text,
  session text,
  rating integer,
  plan_followed integer,
  mistakes text,
  notes text,
  screenshot text,
  emotion text,
  source text not null default 'manual',
  created_at text not null
);

create index if not exists idx_trades_close on trades (close_time);
create index if not exists idx_trades_symbol on trades (symbol);
create index if not exists idx_trades_ticket on trades (ticket);

-- Satu posisi MT5 (ticket) hanya boleh punya satu baris per akun. Sync ulang
-- memperbarui baris yang sama, tidak pernah menggandakan data.
create unique index if not exists uniq_trades_account_ticket
  on trades (coalesce(account, ''), ticket)
  where ticket is not null and ticket <> '';

create table if not exists settings (
  key text primary key,
  value text not null
);

create table if not exists symbols (
  name text primary key,
  digits integer,
  tick_size double precision,
  tick_value double precision,
  contract_size double precision,
  volume_min double precision,
  volume_step double precision,
  currency_profit text,
  updated_at text
);

create table if not exists bot_sessions (
  chat_id text primary key,
  state text not null,
  data text not null default '{}',
  updated_at text not null
);
