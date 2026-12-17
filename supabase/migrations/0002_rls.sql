-- Row-level security. The application checks permissions in every route handler; these policies repeat
-- the same rules in the database so a bug in the app (or a leaked anon key) cannot widen access.

create function current_role_rank() returns integer
language sql stable security definer set search_path = public as $$
  select case (select role from profiles where id = auth.uid())
    when 'admin' then 2
    when 'technician' then 1
    when 'viewer' then 0
    else -1
  end;
$$;

create function is_viewer() returns boolean language sql stable as $$ select current_role_rank() >= 0 $$;
create function is_technician() returns boolean language sql stable as $$ select current_role_rank() >= 1 $$;
create function is_admin() returns boolean language sql stable as $$ select current_role_rank() >= 2 $$;

alter table profiles enable row level security;
alter table tickets enable row level security;
alter table ticket_comments enable row level security;
alter table ticket_events enable row level security;
alter table ticket_kb_links enable row level security;
alter table kb_articles enable row level security;
alter table assets enable row level security;
alter table asset_software enable row level security;
alter table maintenance_records enable row level security;
alter table diagnostic_reports enable row level security;
alter table alerts enable row level security;
alter table notifications enable row level security;
alter table audit_log enable row level security;
alter table workflows enable row level security;
alter table workflow_runs enable row level security;
alter table workflow_run_logs enable row level security;

-- Profiles: everyone signed in can see the directory of IT staff; only admins change roles.
create policy profiles_read on profiles for select using (is_viewer());
create policy profiles_admin_update on profiles for update using (is_admin()) with check (is_admin());

-- Read access for all roles on operational data.
create policy tickets_read on tickets for select using (is_viewer());
create policy ticket_comments_read on ticket_comments for select using (is_viewer());
create policy ticket_events_read on ticket_events for select using (is_viewer());
create policy ticket_kb_links_read on ticket_kb_links for select using (is_viewer());
create policy kb_read on kb_articles for select using (is_viewer());
create policy assets_read on assets for select using (is_viewer());
create policy asset_software_read on asset_software for select using (is_viewer());
create policy maintenance_read on maintenance_records for select using (is_viewer());
create policy diagnostics_read on diagnostic_reports for select using (is_viewer());
create policy alerts_read on alerts for select using (is_viewer());
create policy workflows_read on workflows for select using (is_viewer());
create policy runs_read on workflow_runs for select using (is_viewer());
create policy run_logs_read on workflow_run_logs for select using (is_viewer());

-- Technician writes.
create policy tickets_insert on tickets for insert with check (is_technician());
create policy tickets_update on tickets for update using (is_technician()) with check (is_technician());
create policy ticket_comments_insert on ticket_comments for insert with check (is_technician() and (author_id = auth.uid() or author_id is null));
create policy ticket_events_insert on ticket_events for insert with check (is_technician());
create policy ticket_kb_links_write on ticket_kb_links for all using (is_technician()) with check (is_technician());
create policy kb_insert on kb_articles for insert with check (is_technician());
create policy kb_update on kb_articles for update using (is_technician()) with check (is_technician());
create policy kb_delete on kb_articles for delete using (is_admin());
create policy assets_insert on assets for insert with check (is_technician());
create policy assets_update on assets for update using (is_technician()) with check (is_technician());
create policy asset_software_write on asset_software for all using (is_technician()) with check (is_technician());
create policy maintenance_insert on maintenance_records for insert with check (is_technician());
create policy diagnostics_insert on diagnostic_reports for insert with check (is_technician() and imported_by = auth.uid());
create policy alerts_write on alerts for all using (is_technician()) with check (is_technician());

-- Automation: technicians request runs (as themselves) and the engine records logs; only admins approve,
-- and the approver must differ from the requester (also enforced by a CHECK constraint).
create policy runs_insert on workflow_runs for insert with check (is_technician() and (requested_by = auth.uid() or requested_by is null) and approved_by is null);
create policy runs_update on workflow_runs for update using (is_technician())
  with check (is_technician() and (approved_by is null or (is_admin() and approved_by = auth.uid())));
create policy run_logs_insert on workflow_run_logs for insert with check (is_technician());
-- Workflow definitions are changed only by admins (enable/disable, and scheduler bookkeeping when an admin
-- runs the scheduler). Vercel Cron uses the service role, which bypasses RLS by design.
create policy workflows_admin_update on workflows for update using (is_admin()) with check (is_admin());
revoke update on workflows from authenticated;
grant update (enabled, last_scheduled_at, updated_at) on workflows to authenticated;

-- Notifications: users see their own plus broadcasts. Marking read may only touch read_by.
create policy notifications_read on notifications for select using (user_id = auth.uid() or user_id is null);
create policy notifications_insert on notifications for insert with check (is_technician());
create policy notifications_mark_read on notifications for update using (user_id = auth.uid() or user_id is null)
  with check (user_id = auth.uid() or user_id is null);
revoke update on notifications from authenticated;
grant update (read_by) on notifications to authenticated;

-- Audit log: append-only. No update or delete policy exists for any role, so rows cannot be changed.
create policy audit_insert on audit_log for insert with check (is_viewer() and (actor_id = auth.uid() or actor_id is null));
create policy audit_read on audit_log for select using (is_admin());
