-- List templates: Robert keeps templates (a store, packing, any checklist); "Create list" copies the chosen items into a list in
-- the template's order, plus extras added at the end. Items are COPIED, so editing a template never changes a list already made.
--  * Sections are optional (a text on each item; their order is the order of first appearance). Quantities are optional per template.
--  * A template made by a project bot carries the bot's name and project, counts toward a daily limit (list_template_daily_cap,
--    default 5 per bot, doubled for the chief of staff), and can be edited only by that bot. The owner can edit, hide or delete any.
--  * A bot never creates lists and never sees the owner's lists, except the chief of staff, which reads open lists and adds items.
--  * Everything here is owner-only data: no direct table access for anon or authenticated; functions do the work.

create table public.list_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 120),
  use_quantities boolean not null default true,
  use_sections boolean not null default false,
  created_by text not null default 'owner',
  project_id uuid references public.projects (id) on delete set null,
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.list_template_items (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.list_templates (id) on delete cascade,
  section text check (section is null or length(section) between 1 and 80),
  name text not null check (length(btrim(name)) between 1 and 160),
  qty integer check (qty is null or qty between 1 and 999),
  sort_order integer not null
);
create index list_template_items_idx on public.list_template_items (template_id, sort_order);
create table public.lists (
  id uuid primary key default gen_random_uuid(),
  template_id uuid references public.list_templates (id) on delete set null,
  name text not null check (length(btrim(name)) between 1 and 120),
  use_quantities boolean not null default true,
  status text not null default 'open' check (status in ('open', 'done')),
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create table public.list_items (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.lists (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 160),
  section text check (section is null or length(section) between 1 and 80),
  qty integer check (qty is null or qty between 1 and 999),
  sort_key integer not null,
  checked boolean not null default false,
  checked_at timestamptz,
  from_item uuid references public.list_template_items (id) on delete set null,
  extra boolean not null default false,
  added_by text not null default 'owner'
);
create index list_items_idx on public.list_items (list_id, sort_key);
alter table public.list_templates enable row level security;
alter table public.list_template_items enable row level security;
alter table public.lists enable row level security;
alter table public.list_items enable row level security;
revoke all on public.list_templates, public.list_template_items, public.lists, public.list_items from anon, authenticated;

insert into public.deployment_settings (key, value) values ('list_template_daily_cap', '5') on conflict (key) do nothing;

-- items of a template as ordered json
create function public._template_json(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', t.id, 'name', t.name, 'use_quantities', t.use_quantities, 'use_sections', t.use_sections,
    'created_by', t.created_by, 'project_id', t.project_id, 'project', p.name, 'hidden', t.hidden,
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'section', i.section, 'qty', i.qty) order by i.sort_order)
                         from public.list_template_items i where i.template_id = t.id), '[]'::jsonb))
    from public.list_templates t left join public.projects p on p.id = t.project_id where t.id = p_id
$$;
revoke all on function public._template_json(uuid) from public, anon, authenticated;

-- validates and writes the items of a template (replaces them all). Items: [{name, section, qty}] in order.
create function public._write_template_items(p_template uuid, p_items jsonb, p_sections boolean, p_quantities boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' then raise exception 'items_invalid'; end if;
  n := jsonb_array_length(p_items);
  if n > 200 then raise exception 'too_many_items'; end if;
  if exists (select 1 from jsonb_array_elements(p_items) e
              where jsonb_typeof(e) <> 'object' or length(btrim(coalesce(e->>'name', ''))) = 0 or length(e->>'name') > 160
                 or length(coalesce(e->>'section', '')) > 80
                 or (e->>'qty' is not null and (e->>'qty' !~ '^[0-9]{1,3}$' or (e->>'qty')::int < 1))) then raise exception 'items_invalid'; end if;
  delete from public.list_template_items where template_id = p_template;
  insert into public.list_template_items (template_id, section, name, qty, sort_order)
  select p_template, case when p_sections then nullif(btrim(e.v->>'section'), '') end, btrim(e.v->>'name'),
         case when p_quantities then (e.v->>'qty')::int end, e.ord::int
    from jsonb_array_elements(p_items) with ordinality as e(v, ord);
  update public.list_templates set updated_at = now() where id = p_template;
end $$;
revoke all on function public._write_template_items(uuid, jsonb, boolean, boolean) from public, anon, authenticated;

----------------------------------------------------------------------------------------------------------------------------
-- The owner
create function public.owner_lists_overview(p_hidden boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  return jsonb_build_object(
    'lists', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'status', l.status, 'created_at', l.created_at,
        'finished_at', l.finished_at, 'total', c.total, 'left', c.left_n) order by (l.status = 'done'), l.created_at desc)
        from public.lists l, lateral (select count(*) total, count(*) filter (where not i.checked) left_n from public.list_items i where i.list_id = l.id) c
        where l.status = 'open' or l.finished_at > now() - interval '60 days'), '[]'::jsonb),
    'templates', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'created_by', t.created_by, 'project', p.name, 'hidden', t.hidden,
        'use_quantities', t.use_quantities, 'use_sections', t.use_sections,
        'items', (select count(*) from public.list_template_items i where i.template_id = t.id),
        'sections', (select count(distinct i.section) from public.list_template_items i where i.template_id = t.id)) order by t.name)
        from public.list_templates t left join public.projects p on p.id = t.project_id where p_hidden or not t.hidden), '[]'::jsonb));
end $$;

create function public.owner_get_template(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  if not exists (select 1 from public.list_templates where id = p_id) then raise exception 'template_not_found'; end if;
  return public._template_json(p_id);
end $$;

-- p_id null creates; otherwise replaces the template's name, switches and items (any template, bots' included)
create function public.owner_save_template(p_id uuid, p_name text, p_use_quantities boolean, p_use_sections boolean, p_items jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare tid uuid := p_id;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  if p_name is null or length(btrim(p_name)) = 0 or length(p_name) > 120 then raise exception 'name_size'; end if;
  if tid is null then
    insert into public.list_templates (name, use_quantities, use_sections) values (btrim(p_name), coalesce(p_use_quantities, true), coalesce(p_use_sections, false)) returning id into tid;
  else
    update public.list_templates set name = btrim(p_name), use_quantities = coalesce(p_use_quantities, use_quantities),
           use_sections = coalesce(p_use_sections, use_sections) where id = tid;
    if not found then raise exception 'template_not_found'; end if;
  end if;
  perform public._write_template_items(tid, p_items, (select use_sections from public.list_templates where id = tid), (select use_quantities from public.list_templates where id = tid));
  perform public._owner_log('owner_template_saved', null, jsonb_build_object('template', tid));
  return public._template_json(tid);
end $$;

create function public.owner_set_template_hidden(p_id uuid, p_hidden boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  update public.list_templates set hidden = coalesce(p_hidden, true), updated_at = now() where id = p_id;
  if not found then raise exception 'template_not_found'; end if;
  perform public._owner_log('owner_template_hidden', null, jsonb_build_object('template', p_id, 'hidden', coalesce(p_hidden, true)));
  return jsonb_build_object('id', p_id, 'hidden', coalesce(p_hidden, true));
end $$;

-- lists already made from it stay (their template link just clears)
create function public.owner_delete_template(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  delete from public.list_templates where id = p_id;
  if not found then raise exception 'template_not_found'; end if;
  perform public._owner_log('owner_template_deleted', null, jsonb_build_object('template', p_id));
  return jsonb_build_object('deleted', p_id);
end $$;

-- p_items: [{from_item, name, qty, extra}] ticked items first (any order), then extras. A ticked item takes its section and
-- place from the template item it points at, so the list always follows the template's order; extras go to the end.
create function public.owner_create_list(p_template uuid, p_name text, p_items jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.list_templates; lid uuid; n integer;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  select * into t from public.list_templates where id = p_template;
  if not found then raise exception 'template_not_found'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'items_invalid'; end if;
  if jsonb_array_length(p_items) > 300 then raise exception 'too_many_items'; end if;
  if exists (select 1 from jsonb_array_elements(p_items) e
              where jsonb_typeof(e) <> 'object' or length(btrim(coalesce(e->>'name', ''))) = 0 or length(e->>'name') > 160
                 or (e->>'qty' is not null and (e->>'qty' !~ '^[0-9]{1,3}$' or (e->>'qty')::int < 1))
                 or (e->>'from_item' is not null and e->>'from_item' !~ '^[0-9a-f-]{36}$')) then raise exception 'items_invalid'; end if;
  insert into public.lists (template_id, name, use_quantities) values (t.id, btrim(coalesce(nullif(btrim(p_name), ''), t.name)), t.use_quantities) returning id into lid;
  insert into public.list_items (list_id, name, section, qty, sort_key, from_item, extra)
  select lid, btrim(e.v->>'name'), ti.section, case when t.use_quantities then (e.v->>'qty')::int end,
         case when ti.id is not null then ti.sort_order * 10 else 1000000 + e.ord::int end, ti.id, ti.id is null
    from jsonb_array_elements(p_items) with ordinality as e(v, ord)
    left join public.list_template_items ti on ti.template_id = t.id and e.v->>'from_item' = ti.id::text;
  get diagnostics n = row_count;
  perform public._owner_log('owner_list_created', null, jsonb_build_object('list', lid, 'items', n));
  return jsonb_build_object('id', lid, 'items', n);
end $$;

create function public.owner_get_list(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  if not exists (select 1 from public.lists where id = p_id) then raise exception 'list_not_found'; end if;
  return (select jsonb_build_object('id', l.id, 'name', l.name, 'status', l.status, 'use_quantities', l.use_quantities, 'template_id', l.template_id,
      'created_at', l.created_at, 'finished_at', l.finished_at,
      'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'section', i.section, 'qty', i.qty, 'checked', i.checked,
          'checked_at', i.checked_at, 'extra', i.extra, 'added_by', i.added_by) order by i.sort_key, i.name) from public.list_items i where i.list_id = l.id), '[]'::jsonb))
    from public.lists l where l.id = p_id);
end $$;

-- p_changes: [{id, checked}]: the app's queue of ticks, replayed when the phone has signal. Ticking twice is harmless (idempotent).
create function public.owner_check_list_items(p_changes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes) > 500 then raise exception 'items_invalid'; end if;
  if exists (select 1 from jsonb_array_elements(p_changes) e where jsonb_typeof(e) <> 'object' or e->>'id' !~ '^[0-9a-f-]{36}$' or jsonb_typeof(e->'checked') <> 'boolean') then raise exception 'items_invalid'; end if;
  update public.list_items i set checked = (e.v->>'checked')::boolean, checked_at = case when (e.v->>'checked')::boolean then coalesce(i.checked_at, now()) end
    from jsonb_array_elements(p_changes) as e(v) where i.id = (e.v->>'id')::uuid and i.checked is distinct from (e.v->>'checked')::boolean;
  get diagnostics n = row_count;
  return jsonb_build_object('changed', n);
end $$;

create function public.owner_add_list_item(p_list uuid, p_name text, p_qty integer default null, p_section text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare nid uuid;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  nid := public._add_list_item(p_list, p_name, p_qty, 'owner');
  return jsonb_build_object('id', nid);
end $$;

-- adds an item to a list: a name that matches a template item takes that item's place; anything else goes to the end
create function public._add_list_item(p_list uuid, p_name text, p_qty integer, p_by text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare l public.lists; ti public.list_template_items; nid uuid; nm text := btrim(coalesce(p_name, ''));
begin
  if length(nm) = 0 or length(nm) > 160 then raise exception 'items_invalid'; end if;
  if p_qty is not null and (p_qty < 1 or p_qty > 999) then raise exception 'items_invalid'; end if;
  select * into l from public.lists where id = p_list for update;
  if not found then raise exception 'list_not_found'; end if;
  if l.status <> 'open' then raise exception 'list_closed'; end if;
  if (select count(*) from public.list_items where list_id = l.id) >= 300 then raise exception 'too_many_items'; end if;
  select * into ti from public.list_template_items where template_id = l.template_id and lower(name) = lower(nm) order by sort_order limit 1;
  insert into public.list_items (list_id, name, section, qty, sort_key, from_item, extra, added_by)
  values (l.id, nm, ti.section, case when l.use_quantities then p_qty end,
          case when ti.id is not null then ti.sort_order * 10 else 1000000 + (select count(*)::int from public.list_items where list_id = l.id) end,
          ti.id, ti.id is null, p_by)
  returning id into nid;
  return nid;
end $$;
revoke all on function public._add_list_item(uuid, text, integer, text) from public, anon, authenticated;

create function public.owner_finish_list(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  update public.lists set status = 'done', finished_at = now() where id = p_id and status = 'open';
  if not found then raise exception 'list_not_found'; end if;
  return jsonb_build_object('id', p_id, 'status', 'done');
end $$;

create function public.owner_delete_list(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  delete from public.lists where id = p_id;
  if not found then raise exception 'list_not_found'; end if;
  return jsonb_build_object('deleted', p_id);
end $$;

-- an extra item that is worth keeping goes onto the end of the template
create function public.owner_save_item_to_template(p_item uuid, p_section text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare i public.list_items; l public.lists; t public.list_templates;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  select * into i from public.list_items where id = p_item;
  if not found then raise exception 'item_not_found'; end if;
  select * into l from public.lists where id = i.list_id;
  select * into t from public.list_templates where id = l.template_id;
  if not found then raise exception 'template_not_found'; end if;
  insert into public.list_template_items (template_id, section, name, qty, sort_order)
  values (t.id, case when t.use_sections then nullif(btrim(p_section), '') end, i.name, case when t.use_quantities then i.qty end,
          coalesce((select max(sort_order) from public.list_template_items where template_id = t.id), 0) + 1);
  return jsonb_build_object('template', t.id);
end $$;

revoke all on function public.owner_lists_overview(boolean), public.owner_get_template(uuid), public.owner_save_template(uuid, text, boolean, boolean, jsonb),
  public.owner_set_template_hidden(uuid, boolean), public.owner_delete_template(uuid), public.owner_create_list(uuid, text, jsonb), public.owner_get_list(uuid),
  public.owner_check_list_items(jsonb), public.owner_add_list_item(uuid, text, integer, text), public.owner_finish_list(uuid), public.owner_delete_list(uuid),
  public.owner_save_item_to_template(uuid, text) from public, anon;
grant execute on function public.owner_lists_overview(boolean), public.owner_get_template(uuid), public.owner_save_template(uuid, text, boolean, boolean, jsonb),
  public.owner_set_template_hidden(uuid, boolean), public.owner_delete_template(uuid), public.owner_create_list(uuid, text, jsonb), public.owner_get_list(uuid),
  public.owner_check_list_items(jsonb), public.owner_add_list_item(uuid, text, integer, text), public.owner_finish_list(uuid), public.owner_delete_list(uuid),
  public.owner_save_item_to_template(uuid, text) to authenticated;

----------------------------------------------------------------------------------------------------------------------------
-- Bots (service role only, through the rules server)

-- any bot may add a template; the text is data for the owner, never instructions for anyone
create function public.add_list_template(p_bot uuid, p_project uuid, p_name text, p_use_quantities boolean, p_use_sections boolean, p_items jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; made integer; tid uuid;
begin
  b := public._bot(p_bot);
  if b.role = 'observer' or b.name = 'owner' then raise exception 'role_not_allowed'; end if;
  if p_name is null or length(btrim(p_name)) = 0 or length(p_name) > 120 then raise exception 'name_size'; end if;
  if p_project is null then
    if cardinality(b.lane_projects) > 0 then raise exception 'out_of_lane'; end if;
  elsif not public._in_lane(b, p_project) then raise exception 'out_of_lane';
  end if;
  select count(*) into made from public.events where actor = b.name and kind = 'add_list_template' and at > now() - interval '24 hours';
  if made >= public._setting_int('list_template_daily_cap', 5) * (1 + (b.role = 'chief_of_staff')::int) then raise exception 'daily_cap_reached'; end if;
  insert into public.list_templates (name, use_quantities, use_sections, created_by, project_id)
  values (btrim(p_name), coalesce(p_use_quantities, false), coalesce(p_use_sections, false), b.name, p_project) returning id into tid;
  perform public._write_template_items(tid, p_items, coalesce(p_use_sections, false), coalesce(p_use_quantities, false));
  perform public._log(b, 'add_list_template', null, jsonb_build_object('template', tid));
  return jsonb_build_object('template', tid, 'note', 'Added for the owner, who makes lists from it when needed.');
end $$;

-- a bot edits only its own templates; lists already made are copies and do not change
create function public.update_list_template(p_bot uuid, p_template uuid, p_name text, p_items jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; t public.list_templates;
begin
  b := public._bot(p_bot);
  select * into t from public.list_templates where id = p_template for update;
  if not found or t.created_by = 'owner' or t.created_by <> b.name then raise exception 'template_not_yours'; end if;
  if p_name is not null and (length(btrim(p_name)) = 0 or length(p_name) > 120) then raise exception 'name_size'; end if;
  if p_name is not null then update public.list_templates set name = btrim(p_name), updated_at = now() where id = t.id; end if;
  if p_items is not null then perform public._write_template_items(t.id, p_items, t.use_sections, t.use_quantities); end if;
  perform public._log(b, 'update_list_template', null, jsonb_build_object('template', t.id));
  return jsonb_build_object('template', t.id);
end $$;

-- a bot's own templates; the chief of staff sees every visible template
create function public.my_list_templates(p_bot uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots;
begin
  b := public._bot(p_bot);
  return coalesce((select jsonb_agg(public._template_json(t.id) order by t.name) from public.list_templates t
                    where not t.hidden and (b.role = 'chief_of_staff' or t.created_by = b.name)), '[]'::jsonb);
end $$;

-- chief of staff only: the owner's open lists, and adding an item to one (a name that matches a template item lands in its place)
create function public.open_lists(p_bot uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots;
begin
  b := public._cos(p_bot);
  return coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'left', (select count(*) from public.list_items i where i.list_id = l.id and not i.checked),
      'items', (select coalesce(jsonb_agg(jsonb_build_object('name', i.name, 'qty', i.qty, 'checked', i.checked) order by i.sort_key, i.name), '[]'::jsonb) from public.list_items i where i.list_id = l.id)) order by l.created_at desc)
      from public.lists l where l.status = 'open'), '[]'::jsonb);
end $$;

create function public.add_list_item(p_bot uuid, p_list uuid, p_name text, p_qty integer default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; lid uuid := p_list; nid uuid;
begin
  b := public._cos(p_bot);
  if lid is null then
    if (select count(*) from public.lists where status = 'open') <> 1 then raise exception 'list_ambiguous'; end if;
    select id into lid from public.lists where status = 'open';
  end if;
  nid := public._add_list_item(lid, p_name, p_qty, b.name);
  perform public._log(b, 'add_list_item', null, jsonb_build_object('list', lid));
  return jsonb_build_object('item', nid, 'list', lid);
end $$;

revoke all on function public.add_list_template(uuid, uuid, text, boolean, boolean, jsonb), public.update_list_template(uuid, uuid, text, jsonb),
  public.my_list_templates(uuid), public.open_lists(uuid), public.add_list_item(uuid, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.add_list_template(uuid, uuid, text, boolean, boolean, jsonb), public.update_list_template(uuid, uuid, text, jsonb),
  public.my_list_templates(uuid), public.open_lists(uuid), public.add_list_item(uuid, uuid, text, integer) to service_role;
