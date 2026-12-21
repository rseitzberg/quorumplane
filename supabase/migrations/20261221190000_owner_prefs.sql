-- The owner's look settings (mode, color scheme, custom colors), kept so they follow the owner
-- across devices. One row per owner. Bots cannot read or write it. Nothing private goes in it.

create table public.owner_prefs (
  user_id uuid primary key,
  prefs jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.owner_prefs enable row level security;
revoke all on public.owner_prefs from anon, authenticated;

create function public.owner_get_prefs() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  return coalesce((select prefs from public.owner_prefs where user_id = auth.uid()), '{}'::jsonb);
end $$;

create function public.owner_set_prefs(p_prefs jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  if jsonb_typeof(p_prefs) <> 'object' or length(p_prefs::text) > 1500 then raise exception 'prefs_size'; end if;
  if exists (select 1 from jsonb_object_keys(p_prefs) k where k not in ('mode', 'scheme', 'custom')) then raise exception 'prefs_keys'; end if;
  if p_prefs ? 'mode' and (p_prefs->>'mode') not in ('auto', 'light', 'dark') then raise exception 'prefs_mode'; end if;
  if p_prefs ? 'scheme' and (p_prefs->>'scheme') not in ('inkblue', 'sage', 'teal', 'custom') then raise exception 'prefs_scheme'; end if;
  if p_prefs ? 'custom' then
    if jsonb_typeof(p_prefs->'custom') <> 'object' or exists (select 1 from jsonb_each(p_prefs->'custom') m where jsonb_typeof(m.value) <> 'object' or m.key not in ('light', 'dark')) then raise exception 'prefs_color'; end if;
    if exists (select 1 from jsonb_each(p_prefs->'custom') m, jsonb_each(m.value) c
                where c.key not in ('go', 'no') or c.value #>> '{}' !~ '^#[0-9a-fA-F]{6}$') then raise exception 'prefs_color'; end if;
  end if;
  insert into public.owner_prefs (user_id, prefs) values (auth.uid(), p_prefs)
    on conflict (user_id) do update set prefs = excluded.prefs, updated_at = now();
  return p_prefs;
end $$;

revoke all on function public.owner_get_prefs(), public.owner_set_prefs(jsonb) from public, anon;
grant execute on function public.owner_get_prefs(), public.owner_set_prefs(jsonb) to authenticated;
