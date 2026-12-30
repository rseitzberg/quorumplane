-- Waking a Grok bot. A Grok routine can have a webhook trigger (an address and a key), the same pair of things a Claude
-- project's scheduled task gives. So the same two boxes and the same write-only storage serve both; only the address check
-- and the wording differ. The rules server also checks the host again before it sends (supabase/functions/mcp/wake.ts).
create function public._wake_url_ok(p_platform text, p_url text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(length(p_url) <= 500 and (
       p_url ~ '^https://api\.anthropic\.com/v1/claude_code/routines/[A-Za-z0-9_]{6,100}/fire$'
    or (p_platform = 'grok' and p_url ~ '^https://([a-z0-9-]+\.)+[a-z]{2,24}/[A-Za-z0-9._~/-]+(\?[A-Za-z0-9._~=&%-]+)?$')), false)
$$;
revoke all on function public._wake_url_ok(text, text) from public, anon, authenticated;

do $mig$
declare src text; old text;
begin
  select pg_get_functiondef('public.owner_set_wake(uuid,text,text,integer)'::regprocedure) into src;
  old := $q$if p_url is null or p_url !~ '^https://api\.anthropic\.com/v1/claude_code/routines/[A-Za-z0-9_]{6,100}/fire$' then raise exception 'wake_url_invalid'; end if;$q$;
  if position(old in src) = 0 then raise exception 'owner_set_wake patch did not apply'; end if;
  execute replace(src, old, $q$if not public._wake_url_ok(b.platform, p_url) then raise exception 'wake_url_invalid'; end if;$q$);

  -- the owner is told in the right words which platform refused
  select pg_get_functiondef('public.wake_result(uuid,integer,boolean)'::regprocedure) into src;
  if position($q$ttl := 'Waking stopped working: ' || coalesce(bname, 'a bot');$q$ in src) = 0
     or position($q$when 'refused' then 'Anthropic refused$q$ in src) = 0 then raise exception 'wake_result patch did not apply'; end if;
  src := replace(src, $q$ttl := 'Waking stopped working: ' || coalesce(bname, 'a bot');$q$,
    $q$ttl := 'Waking stopped working: ' || coalesce(bname, 'a bot');
  select case when platform = 'grok' then 'Grok' else 'Anthropic' end into vendor from public.bots where id = l.bot_id;
  fields := case when vendor = 'Grok' then 'web address and key' else 'Fire URL and token' end;$q$);
  src := replace(src, 'reason text; ttl text;', 'reason text; ttl text; vendor text; fields text;');
  src := replace(src, $q$'Anthropic refused the token for $q$, $q$vendor || ' refused the ' || case when vendor = 'Grok' then 'key' else 'token' end || ' for $q$);
  src := replace(src, $q$'Anthropic could not find the routine for $q$, $q$vendor || ' could not find the routine for $q$);
  src := replace(src, $q$(the Fire URL is wrong or the routine was deleted)$q$, $q$(the address is wrong or the routine was deleted)$q$);
  src := replace(src, $q$choose Replace Fire URL and token, and paste the new ones.'$q$, $q$choose Replace ' || fields || ', and paste the new ones.'$q$);
  src := replace(src, $q$'Anthropic turned down the wake for $q$, $q$vendor || ' turned down the wake for $q$);
  src := replace(src, $q$check the Fire URL and token.'$q$, $q$check the ' || fields || '.'$q$);
  src := replace(src, $q$'Anthropic did not answer three wakes$q$, $q$vendor || ' did not answer three wakes$q$);
  src := replace(src, $q$just open its project and say start.$q$, $q$just open the bot and say start.$q$);
  if position($q$'Anthropic $q$ in src) > 0 then raise exception 'wake_result wording patch incomplete'; end if;
  execute src;
end $mig$;
