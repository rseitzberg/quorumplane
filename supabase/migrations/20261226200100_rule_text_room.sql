-- The general rules grew past 6000 characters. A one-rule proposal was only checked against 1500 characters for that rule, so it was accepted, and then
-- approving it put it into the full text, which broke the 6000 limit (check constraint "rule_history_body_check"): a proposal that could never be approved.
--  * A rule text may now be up to 12000 characters (every bot reads the general rules at the start, so there is still a limit).
--  * A proposal whose result would not fit is refused when the bot proposes it (rules_too_long), and again at approval, with a plain reason.

alter table public.rule_history drop constraint rule_history_body_check, add constraint rule_history_body_check check (length(body) between 1 and 12000);
alter table public.rule_proposals drop constraint rule_proposals_body_check, add constraint rule_proposals_body_check check (length(body) between 1 and 12000);

do $mig$
declare src text;
begin
  -- the owner's own edit
  select pg_get_functiondef('public.owner_set_rule(text, text, text)'::regprocedure) into src;
  if src not like '%length(p_body) > 6000%' then raise exception 'owner_set_rule text not as expected'; end if;
  execute replace(src, 'length(p_body) > 6000', 'length(p_body) > 12000');

  -- the bot's proposal: a whole text up to 12000, one numbered rule up to 1500, and the result must fit
  select pg_get_functiondef('public.propose_rule(uuid, text, text, text, integer)'::regprocedure) into src;
  if src not like '%then 6000 else 1500 end%' or src not like '%  insert into public.rule_proposals (key, body, reason, bot, base_version, part)%' then raise exception 'propose_rule text not as expected'; end if;
  src := replace(src, 'then 6000 else 1500 end', 'then 12000 else 1500 end');
  src := replace(src, '  insert into public.rule_proposals (key, body, reason, bot, base_version, part)',
    E'  if p_rule_number is not null and length(coalesce(cur.body, \'\')) > 0 then\n'
    || E'    if length(case when p_rule_number = 0 then btrim(cur.body) || E\'\\n\\n\' || body else public._rule_apply_part(cur.body, p_rule_number, body) end) > 12000 then raise exception \'rules_too_long\'; end if;\n'
    || E'  end if;\n'
    || '  insert into public.rule_proposals (key, body, reason, bot, base_version, part)');
  execute src;

  -- the owner's approval: the text that results must fit (a plain reason instead of the database error)
  select pg_get_functiondef('public.owner_decide_rule(uuid, text, text)'::regprocedure) into src;
  if src not like '%    v := public._rule_put(q.key, txt,%' then raise exception 'owner_decide_rule text not as expected'; end if;
  execute replace(src, '    v := public._rule_put(q.key, txt,', E'    if length(btrim(txt)) > 12000 then raise exception \'rules_too_long\'; end if;\n    v := public._rule_put(q.key, txt,');
end $mig$;
