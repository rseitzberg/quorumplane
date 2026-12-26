-- A bot may say how it feels on a call it already makes (a comment reply, a note, handing in work). The edge function passes the value here after the call
-- succeeded. Only the fixed list is kept; anything else is ignored without an error. It is a plain log entry with no power: the app shows it as the bot's face
-- and never lets it hide a "Problem" or "Needs you" tag. No approval and no separate call for the bot.
create function public.note_mood(p_bot uuid, p_mood text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; m text := lower(btrim(coalesce(p_mood, '')));
begin
  b := public._bot(p_bot);
  if m not in ('neutral', 'happy', 'worried', 'frustrated') then return jsonb_build_object('ignored', true); end if;
  -- at most one every ten seconds per bot
  if exists (select 1 from public.events where actor = b.name and kind = 'mood' and at > now() - interval '10 seconds') then
    return jsonb_build_object('ignored', true);
  end if;
  perform public._log(b, 'mood', null, jsonb_build_object('mood', m));
  return jsonb_build_object('mood', m);
end $$;
revoke all on function public.note_mood(uuid, text) from public, anon, authenticated;
grant execute on function public.note_mood(uuid, text) to service_role;
