-- Comments, step three: a reply that needs the owner's answer.
-- reply_comment takes needs_answer (default false). A plain reply is only shown under the comment. A reply that needs an answer is also put
-- on the owner's "Bots need you" list as an ordinary question (through ask_owner, so it counts in the number, the menu dot and the phone alert,
-- and the same daily limits apply: 10 a day for a bot, the shared limit for a connection). It is always the owner's alone (never
-- the chief's to answer) because the server, not the words, marks it. The kind of reply is decided by this argument, never by what the reply says.

alter table public.comments add column needs_task uuid references public.tasks (id) on delete set null;

drop function public.reply_comment(uuid, uuid, text);
create function public.reply_comment(p_bot uuid, p_comment uuid, p_text text, p_needs_answer boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; c public.comments; txt text := btrim(coalesce(p_text, '')); new_id uuid; asked jsonb; q uuid; made integer;
begin
  b := public._bot(p_bot);
  if char_length(txt) < 1 or char_length(txt) > 400 then raise exception 'reply_length'; end if;
  select * into c from public.comments where id = p_comment and author = 'owner' for update;
  if not found or (c.bot <> b.name and c.handed_to is distinct from b.name) then raise exception 'comment_not_found'; end if;
  if (select count(*) from public.comments x where x.author = b.name and x.created_at > now() - interval '1 day') >= 60 then raise exception 'comment_limit'; end if;
  if coalesce(p_needs_answer, false) then
    -- the same limits as flag_needs_human (the bot's daily number and its connection's), checked before anything is written
    select count(*) into made from public.events where actor = b.name and kind = 'needs_human' and at > now() - interval '24 hours' and not (payload ? 'merged');
    if made >= public._write_cap('requests', b) then raise exception 'needs_you_cap_reached'; end if;
    if b.parent_bot is not null and public._family_count(b, 'needs_human') >= public._conn_cap('requests') then raise exception 'connection_cap_reached'; end if;
    asked := public.ask_owner(p_bot := p_bot, p_question := E'Reply to your comment "' || left(c.text, 120) || E'":\n' || txt, p_title := 'Reply to your comment: ' || left(txt, 100));
    q := (asked->>'task')::uuid;
  end if;
  insert into public.comments (event_id, bot, author, parent_id, text, needs_task) values (c.event_id, c.bot, b.name, c.id, txt, q) returning id into new_id;
  if c.bot = b.name then update public.comments set replied_at = now(), seen_at = coalesce(seen_at, now()) where id = c.id;
  else update public.comments set chief_seen_at = coalesce(chief_seen_at, now()) where id = c.id; end if;
  perform public._log(b, 'comment_reply', (select e.task_id from public.events e where e.id = c.event_id), jsonb_build_object('comment', c.id, 'needs_answer', q is not null));
  return jsonb_build_object('id', new_id, 'replied_to', c.id, 'needs_answer', q is not null);
end $$;
revoke all on function public.reply_comment(uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.reply_comment(uuid, uuid, text, boolean) to service_role;

-- the owner's view: a reply that needs an answer says so until the question is answered
create or replace function public.owner_comments(p_events bigint[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  if p_events is null or cardinality(p_events) > 200 then raise exception 'one_to_200_posts'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'event_id', c.event_id, 'author', c.author, 'parent_id', c.parent_id,
           'text', c.text, 'at', c.created_at,
           'state', case when c.author <> 'owner' then 'reply' when c.replied_at is not null then 'replied'
                         when c.handed_to is not null then 'handed' when c.seen_at is not null then 'seen' else 'sent' end,
           'handed_to', c.handed_to,
           'needs_answer', c.needs_task is not null and exists (select 1 from public.tasks t where t.id = c.needs_task and t.status <> 'done'),
           'bot_last_seen', case when c.author = 'owner' and c.seen_at is null then (select b.last_seen from public.bots b where b.name = c.bot) end)
           order by c.created_at)
         from public.comments c where c.event_id = any (p_events)), '[]'::jsonb);
end $$;
