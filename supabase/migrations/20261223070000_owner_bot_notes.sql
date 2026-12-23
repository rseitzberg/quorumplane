-- The owner can read a bot's own scratch pad (its bot-scope memory notes) on the bot's page. Read-only, owner only.
-- Notes whose key mentions "recover" are never returned. Other bots still cannot read each other's scratch pad.
create function public.owner_bot_notes(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  if not exists (select 1 from public.bots where id = p_id) then raise exception 'unknown_bot'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('key', x.key, 'content', x.content, 'version', x.version, 'updated_at', x.updated_at)
                     order by x.updated_at desc)
                    from (select m.* from public.memory_notes m
                           where m.scope = 'bot' and m.bot_id = p_id and m.key !~* 'recover'
                           order by m.updated_at desc limit 100) x), '[]'::jsonb);
end $$;
revoke all on function public.owner_bot_notes(uuid) from public, anon;
grant execute on function public.owner_bot_notes(uuid) to authenticated;
