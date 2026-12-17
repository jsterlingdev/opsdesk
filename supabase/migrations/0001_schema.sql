-- OpsDesk schema. Column names are snake_case; the app converts to camelCase at the data-store boundary.

create extension if not exists pgcrypto;

create type role as enum ('viewer', 'technician', 'admin');
create type ticket_status as enum ('new', 'open', 'in_progress', 'pending', 'resolved', 'closed');
create type ticket_priority as enum ('low', 'medium', 'high', 'critical');
create type ticket_category as enum ('network', 'account_access', 'email_collaboration', 'hardware', 'software', 'printing', 'security', 'other');
create type asset_type as enum ('laptop', 'desktop', 'server', 'printer', 'network_device', 'mobile');
create type asset_status as enum ('active', 'in_repair', 'in_storage', 'retired');
create type asset_health as enum ('healthy', 'warning', 'critical', 'unknown');
create type alert_severity as enum ('info', 'warning', 'critical');
create type run_status as enum ('pending_approval', 'running', 'succeeded', 'failed', 'rejected', 'cancelled');
create type log_level as enum ('info', 'warn', 'error', 'debug');

create table profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  full_name text not null,
  role role not null default 'viewer',
  title text,
  created_at timestamptz not null default now()
);

create sequence ticket_number_seq start 1001;

create table assets (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  type asset_type not null,
  manufacturer text,
  model text,
  serial_number text,
  os text,
  cpu text,
  ram_gb numeric,
  storage_gb numeric,
  storage_free_gb numeric,
  owner_name text,
  owner_email text,
  location text,
  status asset_status not null default 'active',
  health asset_health not null default 'unknown',
  warranty_expires date,
  purchased_at date,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table tickets (
  id uuid primary key default gen_random_uuid(),
  number integer not null unique default nextval('ticket_number_seq'),
  title text not null check (char_length(title) between 5 and 160),
  description text not null check (char_length(description) <= 5000),
  status ticket_status not null default 'new',
  priority ticket_priority not null default 'medium',
  category ticket_category not null default 'other',
  requester_name text not null,
  requester_email text not null,
  assignee_id uuid references profiles (id) on delete set null,
  asset_id uuid references assets (id) on delete set null,
  sla_due_at timestamptz not null,
  first_response_at timestamptz,
  resolved_at timestamptz,
  resolution_notes text,
  ai_triage jsonb,
  ai_summary text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index tickets_status_idx on tickets (status);
create index tickets_created_idx on tickets (created_at desc);
create index tickets_assignee_idx on tickets (assignee_id);
create index tickets_asset_idx on tickets (asset_id);

create table ticket_comments (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references tickets (id) on delete cascade,
  author_id uuid references profiles (id) on delete set null,
  author_name text not null,
  body text not null check (char_length(body) <= 5000),
  internal boolean not null default false,
  created_at timestamptz not null default now()
);
create index ticket_comments_ticket_idx on ticket_comments (ticket_id);

create table ticket_events (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references tickets (id) on delete cascade,
  actor_id uuid references profiles (id) on delete set null,
  actor_name text not null,
  type text not null,
  data jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index ticket_events_ticket_idx on ticket_events (ticket_id, created_at);

create table kb_articles (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  category text not null,
  tags text[] not null default '{}',
  summary text not null,
  body text not null,
  author_id uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table ticket_kb_links (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references tickets (id) on delete cascade,
  article_id uuid not null references kb_articles (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (ticket_id, article_id)
);

create table asset_software (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references assets (id) on delete cascade,
  name text not null,
  version text,
  publisher text,
  created_at timestamptz not null default now()
);
create index asset_software_asset_idx on asset_software (asset_id);

create table maintenance_records (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references assets (id) on delete cascade,
  kind text not null,
  notes text not null,
  performed_by text not null,
  performed_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table diagnostic_reports (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references assets (id) on delete cascade,
  hostname text not null,
  collected_at timestamptz not null,
  health_score integer not null check (health_score between 0 and 100),
  findings jsonb not null default '[]',
  report jsonb not null,
  imported_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index diagnostic_reports_asset_idx on diagnostic_reports (asset_id, collected_at desc);

create table alerts (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references assets (id) on delete cascade,
  severity alert_severity not null,
  kind text not null,
  message text not null,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);
create index alerts_open_idx on alerts (asset_id) where resolved_at is null;

create table notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references profiles (id) on delete cascade,
  kind text not null,
  title text not null,
  body text not null,
  link text,
  read_by uuid[] not null default '{}',
  created_at timestamptz not null default now()
);
create index notifications_user_idx on notifications (user_id, created_at desc);

create table audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references profiles (id) on delete set null,
  actor_email text not null,
  action text not null,
  entity_type text not null,
  entity_id text,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index audit_log_created_idx on audit_log (created_at desc);

create table workflows (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  name text not null,
  description text not null,
  category text not null,
  trigger jsonb not null,
  conditions jsonb,
  steps jsonb not null,
  input_fields jsonb not null default '[]',
  requires_approval boolean not null default false,
  enabled boolean not null default true,
  last_scheduled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table workflow_runs (
  id uuid primary key default gen_random_uuid(),
  workflow_id uuid not null references workflows (id) on delete cascade,
  workflow_key text not null,
  workflow_name text not null,
  status run_status not null,
  dry_run boolean not null default false,
  trigger_type text not null,
  context jsonb not null default '{}',
  output jsonb not null default '{}',
  attempt integer not null default 1,
  retry_of uuid references workflow_runs (id) on delete set null,
  requested_by uuid references profiles (id) on delete set null,
  requested_by_name text not null,
  approved_by uuid references profiles (id) on delete set null,
  approved_at timestamptz,
  rejection_reason text,
  error text,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  -- Separation of duties enforced in the database as well as the app.
  constraint approver_is_not_requester check (approved_by is null or requested_by is null or approved_by <> requested_by)
);
create index workflow_runs_created_idx on workflow_runs (created_at desc);
create index workflow_runs_status_idx on workflow_runs (status);

create table workflow_run_logs (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references workflow_runs (id) on delete cascade,
  step_index integer not null,
  step_key text not null,
  level log_level not null,
  message text not null,
  simulated boolean not null default false,
  data jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index workflow_run_logs_run_idx on workflow_run_logs (run_id, created_at);

-- Allocates the next human-friendly ticket number (INC-1001, …).
create function next_ticket_number() returns integer
language sql security definer set search_path = public as $$
  select nextval('ticket_number_seq')::integer;
$$;

-- New auth users get a viewer profile; an admin promotes them.
create function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, email, full_name, role)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)), 'viewer')
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
for each row execute function handle_new_user();
