-- Search across knowledge entries and the notes a bot may read, with Postgres full-text search (no extras).
-- Results are short (id, title, a snippet, trust, date) so a bot fetches the full text only when it needs it.
-- Access is the same as everywhere else: a bot's lane, private projects, recovery, paused bots. Only rows the
-- bot may already read are ever matched, ranked or counted, so a search cannot reveal, count or hint at anything
-- else. Approved entries rank above unreviewed ones.
-- Filters (all optional, applied together): project, kind, filing bot, trust level, date range and one tag.
-- Notes are matched only when no entry-only filter (kind, bot, trust, tag) is given.

alter table public.entries add column tags text[] not null default '{}'
  check (cardinality(tags) <= 8 and array_to_string(tags, ' ') !~ '[^a-z0-9_ -]');
create index entries_tags_idx on public.entries using gin (tags);
create index entries_bot_idx on public.entries (bot, created_at desc);
create index entries_trust_idx on public.entries (trust, created_at desc);
create index entries_created_idx on public.entries (created_at desc);

-- log_entry gains optional tags (a short lowercase label, e.g. refrigeration); same rules as before.
drop function public.log_entry(uuid, uuid, text, text, jsonb, uuid[]);
create function public.log_entry(p_bot uuid, p_project uuid, p_kind text, p_title text, p_data jsonb,
                                 p_links uuid[] default '{}', p_tags text[] default '{}') returns jsonb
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
  if cardinality(coalesce(p_tags, '{}')) > 8 or array_to_string(coalesce(p_tags, '{}'), ' ') ~ '[^a-z0-9_ -]' then raise exception 'bad_tags'; end if;
  insert into public.entries (project_id, kind, title, data, links, bot, tags)
  values (p_project, p_kind, p_title, p_data, coalesce(p_links, '{}'), b.name, coalesce(p_tags, '{}')) returning id into eid;
  perform public._log(b, 'entry', null, jsonb_build_object('entry', eid, 'kind', p_kind));
  return jsonb_build_object('entry', eid, 'trust', 'unreviewed');
end $$;
revoke all on function public.log_entry(uuid, uuid, text, text, jsonb, uuid[], text[]) from public, anon, authenticated;
grant execute on function public.log_entry(uuid, uuid, text, text, jsonb, uuid[], text[]) to service_role;

alter table public.entries add column search tsvector generated always as (
  setweight(to_tsvector('english'::regconfig, title), 'A') || jsonb_to_tsvector('english'::regconfig, data, '["string"]'::jsonb)) stored;
create index entries_search_idx on public.entries using gin (search);

alter table public.memory_notes add column search tsvector generated always as (
  setweight(to_tsvector('english'::regconfig, key), 'A') || to_tsvector('english'::regconfig, content)) stored;
create index memory_notes_search_idx on public.memory_notes using gin (search);

create function public.search_knowledge(p_bot uuid, p_query text, p_project uuid default null,
                                        p_kind text default null, p_limit integer default 10,
                                        p_filed_by text default null, p_trust text default null,
                                        p_since timestamptz default null, p_until timestamptz default null,
                                        p_tag text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; q tsquery; lim integer;
begin
  b := public._bot(p_bot);
  if p_query is null or length(btrim(p_query)) < 2 or length(p_query) > 200 then raise exception 'query_required'; end if;
  q := websearch_to_tsquery('english', p_query);
  lim := least(greatest(coalesce(p_limit, 10), 1), 20);
  -- Pick the best rows first from the cheap keys, then build the snippets for only those few.
  return coalesce((select jsonb_agg(r.item order by r.rk desc, r.sc desc, r.at desc) from (
    select case u.src when 'e' then
             jsonb_build_object('source', 'entry', 'id', e.id, 'title', e.title, 'kind', e.kind,
               'project', (select pr.name from public.projects pr where pr.id = e.project_id), 'project_id', e.project_id,
               'trust', e.trust, 'date', e.created_at, 'tags', e.tags, 'bot', e.bot,
               'snippet', ts_headline('english', left(regexp_replace(e.title || '. ' || e.data::text, '[{}"\[\]]', ' ', 'g'), 4000), q,
                                      'MaxFragments=1,MaxWords=28,MinWords=10,StartSel=[,StopSel=]'))
           else
             jsonb_build_object('source', 'note', 'scope', n.scope, 'title', n.key, 'project_id', n.project_id,
               'project', (select pr.name from public.projects pr where pr.id = n.project_id),
               'trust', 'note', 'date', n.updated_at, 'version', n.version,
               'snippet', ts_headline('english', left(n.content, 4000), q, 'MaxFragments=1,MaxWords=28,MinWords=10,StartSel=[,StopSel=]'))
           end as item, u.rk, u.sc, u.at
      from (
        select * from (
          select 'e' as src, e.id as id, case e.trust when 'approved' then 2 when 'bot_checked' then 1 else 0 end as rk,
                 ts_rank(e.search, q) as sc, e.created_at as at
            from public.entries e
           where e.search @@ q and public._in_lane(b, e.project_id)
             and (p_project is null or e.project_id = p_project) and (p_kind is null or e.kind = p_kind)
             and (p_filed_by is null or e.bot = p_filed_by) and (p_trust is null or e.trust = p_trust)
             and (p_since is null or e.created_at >= p_since) and (p_until is null or e.created_at < p_until)
             and (p_tag is null or e.tags @> array[p_tag])
          union all
          select 'n', n.id, 1, ts_rank(n.search, q), n.updated_at
            from public.memory_notes n
           where p_kind is null and p_filed_by is null and p_trust is null and p_tag is null
             and (p_since is null or n.updated_at >= p_since) and (p_until is null or n.updated_at < p_until)
             and n.search @@ q and n.key !~* 'recover'
             and ((n.scope = 'system' and p_project is null)
                  or (n.scope = 'project' and public._in_lane(b, n.project_id) and (p_project is null or n.project_id = p_project))
                  or (n.scope = 'bot' and n.bot_id = b.id and p_project is null))
        ) k order by rk desc, sc desc, at desc limit lim) u
      left join public.entries e on u.src = 'e' and e.id = u.id
      left join public.memory_notes n on u.src = 'n' and n.id = u.id) r), '[]'::jsonb);
end $$;

create function public.read_entry(p_bot uuid, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; e public.entries;
begin
  b := public._bot(p_bot);
  select * into e from public.entries where id = p_id;
  if not found or not public._in_lane(b, e.project_id) then raise exception 'entry_not_found'; end if;
  return jsonb_build_object('id', e.id, 'project_id', e.project_id, 'kind', e.kind, 'title', e.title, 'data', e.data,
                            'trust', e.trust, 'links', e.links, 'bot', e.bot, 'created_at', e.created_at);
end $$;

revoke all on function public.search_knowledge(uuid, text, uuid, text, integer, text, text, timestamptz, timestamptz, text), public.read_entry(uuid, uuid) from public, anon, authenticated;
grant execute on function public.search_knowledge(uuid, text, uuid, text, integer, text, text, timestamptz, timestamptz, text), public.read_entry(uuid, uuid) to service_role;
