-- Knowledge-base log: structured records a bot files after a job ("log it"). A record is a kind
-- plus JSON data, so an install defines its own kinds without a migration. Records start
-- unreviewed. A bot cannot raise trust; only the owner can, from the screen. No customer, site or
-- personal names belong in a record (the tool description says so; the owner reviews).

create table public.entries (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id),
  kind       text not null check (kind ~ '^[a-z][a-z0-9_]{1,39}$'),
  title      text not null check (length(btrim(title)) between 1 and 160),
  data       jsonb not null check (jsonb_typeof(data) = 'object' and length(data::text) <= 8000),
  trust      text not null default 'unreviewed' check (trust in ('unreviewed', 'bot_checked', 'approved')),
  links      uuid[] not null default '{}' check (cardinality(links) <= 10),
  bot        text not null,
  created_at timestamptz not null default now()
);
create index entries_project_kind on public.entries (project_id, kind, created_at desc);
alter table public.entries enable row level security;
revoke all on public.entries from anon, authenticated;
grant select on public.entries to authenticated;
create policy owner_read_entries on public.entries for select to authenticated using (public.is_owner());

-- Bot tool: file a record in your own lane. Max 10 per bot per 24 hours.
create function public.log_entry(p_bot uuid, p_project uuid, p_kind text, p_title text, p_data jsonb,
                                 p_links uuid[] default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; made integer; eid uuid;
begin
  b := public._bot(p_bot);
  if not public._in_lane(b, p_project) then raise exception 'out_of_lane'; end if;
  select count(*) into made from public.events
   where actor = b.name and kind = 'entry' and at > now() - interval '24 hours';
  if made >= 10 then raise exception 'daily_cap_reached'; end if;
  if exists (select 1 from unnest(coalesce(p_links, '{}')) l where not exists (select 1 from public.entries e where e.id = l and e.project_id = p_project)) then
    raise exception 'link_not_found';
  end if;
  insert into public.entries (project_id, kind, title, data, links, bot)
  values (p_project, p_kind, p_title, p_data, coalesce(p_links, '{}'), b.name) returning id into eid;
  perform public._log(b, 'entry', null, jsonb_build_object('entry', eid, 'kind', p_kind));
  return jsonb_build_object('entry', eid, 'trust', 'unreviewed');
end $$;

-- Bot tool: read records in your lane. Trust is shown so a bot treats unreviewed ones as unconfirmed.
create function public.list_entries(p_bot uuid, p_project uuid default null, p_kind text default null,
                                    p_limit integer default 20) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots;
begin
  b := public._bot(p_bot);
  return coalesce((select jsonb_agg(x) from (
    select e.id, e.project_id, e.kind, e.title, e.data, e.trust, e.links, e.bot, e.created_at
      from public.entries e
     where e.project_id = any (b.lane_projects)
       and (p_project is null or e.project_id = p_project)
       and (p_kind is null or e.kind = p_kind)
     order by e.created_at desc limit least(greatest(coalesce(p_limit, 20), 1), 50)) x), '[]'::jsonb);
end $$;

-- Owner control, from the screen.
create function public.owner_set_entry_trust(p_id uuid, p_trust text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  if p_trust not in ('unreviewed', 'bot_checked', 'approved') then raise exception 'status_path_refused'; end if;
  update public.entries set trust = p_trust where id = p_id;
  if not found then raise exception 'not_found'; end if;
  insert into public.events (actor, kind, payload) values ('owner', 'entry_trust', jsonb_build_object('entry', p_id, 'trust', p_trust));
  return jsonb_build_object('id', p_id, 'trust', p_trust);
end $$;

revoke all on function public.log_entry(uuid, uuid, text, text, jsonb, uuid[]), public.list_entries(uuid, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.log_entry(uuid, uuid, text, text, jsonb, uuid[]), public.list_entries(uuid, uuid, text, integer) to service_role;
revoke all on function public.owner_set_entry_trust(uuid, text) from public, anon;
grant execute on function public.owner_set_entry_trust(uuid, text) to authenticated;
