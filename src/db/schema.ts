import type { Database } from "./database";

export const SCHEMA_SQL = `
create table if not exists accounts (
  installation_id bigint primary key,
  owner text not null,
  stripe_customer_id text,
  subscription_status text not null default 'none',
  trial_end timestamptz
);
create table if not exists repos (
  full_name text primary key,
  installation_id bigint not null,
  is_private boolean not null,
  default_branch text not null
);
create table if not exists workflow_runs (
  id bigint primary key,
  repo text not null,
  workflow_name text not null,
  head_branch text not null,
  default_branch text not null,
  event text not null,
  conclusion text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  run_attempt int not null
);
create table if not exists workflow_jobs (
  id bigint primary key,
  run_id bigint not null,
  name text not null,
  os text not null,
  started_at timestamptz not null,
  completed_at timestamptz not null,
  conclusion text not null,
  run_attempt int not null,
  runner_multiplier real
);
create table if not exists findings (
  id bigserial primary key,
  repo text not null,
  detector text not null,
  wasted_minutes real not null,
  wasted_dollars real not null,
  evidence jsonb not null,
  fix text not null,
  generated_at timestamptz not null default now()
);
`;

export async function migrate(db: Database): Promise<void> {
  await db.exec(SCHEMA_SQL);
}
