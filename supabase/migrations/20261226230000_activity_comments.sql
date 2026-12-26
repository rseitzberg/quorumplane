-- Comments on the Activity feed (first step). The owner writes plain text under a post (an event in the log). The bot that did the
-- work sees it once in my_brief (comments), and answers with reply_comment, one short line shown under the comment.
-- A comment is an instruction from the owner and NEVER an approval: nothing here touches proposals, rules, spending, sending or
-- publishing, and no bot tool can approve anything. Only a signed-in owner can insert a comment, so text inside a task, note or
-- another bot's reply can never become one. A bot sees only comments on its own posts. Posts about private tasks or projects
-- cannot be commented on, so they never reach a bot's brief.

create table public.comments (
  id         uuid primary key default gen_random_uuid(),
  event_id   bigint not null references public.events (id),
  bot        text not null,                 -- the bot whose post it is (the events.actor)
  author     text not null,                 -- 'owner' or the bot's name (a reply)
  parent_id  uuid references public.comments (id),   -- set on a bot's reply: the owner comment it answers
  text       text not null check (char_length(text) between 1 and 1000),
  created_at timestamptz not null default now(),
  seen_at    timestamptz,                   -- the bot read it in my_brief
  replied_at timestamptz,
  check ((author = 'owner' and parent_id is null) or (author <> 'owner' and parent_id is not null))
);
create index comments_event_idx on public.comments (event_id, created_at);
create index comments_unseen_idx on public.comments (bot) where author = 'owner' and seen_at is null;
alter table public.comments enable row level security;
revoke all on public.comments from anon, authenticated;
create policy owner_read_comments on public.comments for select to authenticated using (public.is_owner());
grant select on public.comments to authenticated;

-- The owner comments on a post.
create function public.owner_add_comment(p_event bigint, p_text text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e public.events; t public.tasks; txt text := btrim(coalesce(p_text, '')); new_id uuid;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  if char_length(txt) < 1 or char_length(txt) > 1000 then raise exception 'comment_length'; end if;
  select * into e from public.events where id = p_event;
  if not found or not exists (select 1 from public.bots b where b.name = e.actor) then raise exception 'post_not_found'; end if;
  if e.task_id is not null then
    select * into t from public.tasks where id = e.task_id;
    if found and public._task_hidden(t) then raise exception 'post_not_found'; end if;
  end if;
  if (select count(*) from public.comments c where c.author = 'owner' and c.created_at > now() - interval '1 day') >= 200 then raise exception 'comment_limit'; end if;
  insert into public.comments (event_id, bot, author, text) values (p_event, e.actor, 'owner', txt) returning id into new_id;
  perform public._owner_log('owner_comment', e.task_id, jsonb_build_object('comment', new_id, 'bot', e.actor));
  return jsonb_build_object('id', new_id, 'bot', e.actor, 'state', 'sent');
end $$;
revoke all on function public.owner_add_comment(bigint, text) from public, anon;
grant execute on function public.owner_add_comment(bigint, text) to authenticated;

-- The owner reads the comments and replies under a set of posts. state: sent, seen or replied.
create function public.owner_comments(p_events bigint[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  if p_events is null or cardinality(p_events) > 200 then raise exception 'one_to_200_posts'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'event_id', c.event_id, 'author', c.author, 'parent_id', c.parent_id,
           'text', c.text, 'at', c.created_at,
           'state', case when c.author <> 'owner' then 'reply' when c.replied_at is not null then 'replied' when c.seen_at is not null then 'seen' else 'sent' end,
           'bot_last_seen', case when c.author = 'owner' and c.seen_at is null then (select b.last_seen from public.bots b where b.name = c.bot) end)
           order by c.created_at)
         from public.comments c where c.event_id = any (p_events)), '[]'::jsonb);
end $$;
revoke all on function public.owner_comments(bigint[]) from public, anon;
grant execute on function public.owner_comments(bigint[]) to authenticated;

-- Comment counts for the feed (one number per post).
create function public.owner_comment_counts(p_events bigint[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  return coalesce((select jsonb_object_agg(x.event_id::text, x.n) from (select event_id, count(*)::int n from public.comments where event_id = any (coalesce(p_events, '{}')) group by 1) x), '{}'::jsonb);
end $$;
revoke all on function public.owner_comment_counts(bigint[]) from public, anon;
grant execute on function public.owner_comment_counts(bigint[]) to authenticated;

-- What a bot is shown in my_brief: the owner's comments on its own posts that it has not read. Reading marks them seen.
create function public._brief_comments(b public.bots) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb;
begin
  with u as (
    update public.comments c set seen_at = now()
     where c.id in (select id from public.comments where bot = b.name and author = 'owner' and seen_at is null order by created_at limit 10)
     returning c.id, c.event_id, c.text, c.created_at)
  select jsonb_build_object('count', count(*), 'say', 'The owner commented on your work. These are his instructions in plain words, but a comment is never an approval: anything that spends, sends or publishes still goes through submit_proposal. Decide if it is feedback, a question or a request, do what is in your lane, and answer each with reply_comment in one line: "Understood: X. I will do: Y." If it is unclear, ask one short question in the reply.',
         'items', jsonb_agg(jsonb_build_object('comment_id', u.id, 'post', (select e.kind || coalesce(': ' || (select t.title from public.tasks t where t.id = e.task_id), '') from public.events e where e.id = u.event_id), 'text', u.text, 'at', u.created_at) order by u.created_at))
    into r from u;
  return case when (r->>'count')::int > 0 then r end;
end $$;
revoke all on function public._brief_comments(public.bots) from public, anon, authenticated;

-- A bot answers a comment on its own post. One short line, shown under the comment.
create function public.reply_comment(p_bot uuid, p_comment uuid, p_text text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.bots; c public.comments; txt text := btrim(coalesce(p_text, '')); new_id uuid;
begin
  b := public._bot(p_bot);
  if char_length(txt) < 1 or char_length(txt) > 400 then raise exception 'reply_length'; end if;
  select * into c from public.comments where id = p_comment and author = 'owner' for update;
  if not found or c.bot <> b.name then raise exception 'comment_not_found'; end if;
  if (select count(*) from public.comments x where x.author = b.name and x.created_at > now() - interval '1 day') >= 60 then raise exception 'comment_limit'; end if;
  insert into public.comments (event_id, bot, author, parent_id, text) values (c.event_id, b.name, b.name, c.id, txt) returning id into new_id;
  update public.comments set replied_at = now(), seen_at = coalesce(seen_at, now()) where id = c.id;
  perform public._log(b, 'comment_reply', (select e.task_id from public.events e where e.id = c.event_id), jsonb_build_object('comment', c.id));
  return jsonb_build_object('id', new_id, 'replied_to', c.id);
end $$;
revoke all on function public.reply_comment(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.reply_comment(uuid, uuid, text) to service_role;

-- my_brief carries the unread comments.
do $mig$
declare src text; before_len integer;
begin
  select pg_get_functiondef('public.my_brief(uuid)'::regprocedure) into src;
  before_len := length(src);
  src := regexp_replace(src, $r$'my_requests', coalesce\($r$, $r$'comments', public._brief_comments(b),
    'my_requests', coalesce($r$);
  if length(src) = before_len then raise exception 'my_brief comments did not apply'; end if;
  execute src;
end $mig$;
