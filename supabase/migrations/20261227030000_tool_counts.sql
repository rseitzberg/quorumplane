-- Calls per tool, per bot and day (counts only, kept 30 days), shown in the observer overview. It answers "which tools is a busy bot using?"
-- before any limit is chosen. Nothing is stored about what was asked, only the tool name and how many times.
create table public.bot_tool_daily (
  bot_id uuid not null references public.bots (id) on delete cascade,
  day date not null,
  tool text not null,
  calls integer not null default 0,
  primary key (bot_id, day, tool)
);
alter table public.bot_tool_daily enable row level security;
revoke all on public.bot_tool_daily from public, anon, authenticated;
grant all on public.bot_tool_daily to service_role;

do $$
declare def text;
begin
  def := pg_get_functiondef((select oid from pg_proc where proname = 'usage_record' and pronamespace = 'public'::regnamespace));
  if position($q$  insert into public.bot_usage_live as l (bot_id, refused_streak, last_call_at) values$q$ in def) = 0 then raise exception 'text not as expected'; end if;
  def := replace(def, $q$  insert into public.bot_usage_live as l (bot_id, refused_streak, last_call_at) values$q$,
$q$  -- per-tool counts: at most 60 different names per bot and day (an invented name is counted as "other")
  insert into public.bot_tool_daily as d (bot_id, day, tool, calls)
  values (p_bot, current_date,
          case when exists (select 1 from public.bot_tool_daily x where x.bot_id = p_bot and x.day = current_date and x.tool = left(p_tool, 40))
                 or (select count(*) from public.bot_tool_daily x where x.bot_id = p_bot and x.day = current_date) < 60
               then left(coalesce(p_tool, 'unknown'), 40) else 'other' end, 1)
  on conflict (bot_id, day, tool) do update set calls = d.calls + 1;
  delete from public.bot_tool_daily where bot_id = p_bot and day < current_date - 30;
  insert into public.bot_usage_live as l (bot_id, refused_streak, last_call_at) values$q$);
  execute def;
end $$;

-- the observer overview gets tool_counts: per bot, per day (last 3 days), the tools it called and how often (top 12)
do $$
declare def text;
begin
  def := pg_get_functiondef('public.observer_overview(uuid)'::regprocedure);
  if position($q$    'limits', public._limits_overview(),$q$ in def) = 0 then raise exception 'text not as expected'; end if;
  def := replace(def, $q$    'limits', public._limits_overview(),$q$,
$q$    'tool_counts', coalesce((select jsonb_agg(jsonb_build_object('bot', bt.name, 'day', t.day, 'tools', t.tools) order by t.day desc, bt.name)
               from (select r.bot_id, r.day, jsonb_object_agg(r.tool, r.calls order by r.calls desc) tools
                       from (select d.*, row_number() over (partition by d.bot_id, d.day order by d.calls desc, d.tool) rn
                               from public.bot_tool_daily d where d.day >= current_date - 2) r where r.rn <= 12 group by r.bot_id, r.day) t
               join public.bots bt on bt.id = t.bot_id), '[]'::jsonb),
    'limits', public._limits_overview(),$q$);
  execute def;
end $$;
