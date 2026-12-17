-- Used by scripts/seed-supabase.ts (service role only) to move the ticket sequence past seeded numbers.
create function set_ticket_sequence(value integer) returns void
language sql security definer set search_path = public as $$
  select setval('ticket_number_seq', value);
$$;

revoke execute on function set_ticket_sequence(integer) from public, anon, authenticated;
