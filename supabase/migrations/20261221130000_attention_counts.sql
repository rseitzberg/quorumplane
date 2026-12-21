-- Counts only, for a scheduled check that tells the owner when something needs him. It returns
-- numbers, never titles or text, and only on a deployment that publishes its data (the demo).
-- On a private deployment it returns nothing, so it reveals nothing there.
create function public.attention_counts() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when public.public_read_enabled() then jsonb_build_object(
    'pending_proposals', (select count(*) from public.proposals where status = 'pending'),
    'in_review', (select count(*) from public.tasks where status = 'review'),
    'blocked', (select count(*) from public.tasks where status = 'blocked'),
    'needs_owner', (select count(*) from public.tasks where needs_human and status not in ('done', 'dropped')),
    'entries_unreviewed', (select count(*) from public.entries where trust = 'unreviewed'))
  else null end
$$;
revoke all on function public.attention_counts() from public;
grant execute on function public.attention_counts() to anon, authenticated, service_role;
