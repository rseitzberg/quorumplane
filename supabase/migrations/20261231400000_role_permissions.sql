-- Roles and approvals, step 1: today's five roles as data. Nothing uses it to decide yet, so nothing changes for anyone.
-- A permission is one action of the rules server, by name. scripts/test-role-permissions.mjs fails when the table and the server's
-- menu for a role differ: a migration that goes with a new action adds its rows here.
create table public.roles (
  name text primary key,
  label text not null,
  builtin boolean not null default false
);
create table public.role_permissions (
  role text not null references public.roles (name) on delete cascade,
  permission text not null check (permission ~ '^[a-z][a-z0-9_]{1,59}$'),
  primary key (role, permission)
);
alter table public.roles enable row level security;
alter table public.role_permissions enable row level security;
revoke all on public.roles, public.role_permissions from public, anon, authenticated;

insert into public.roles (name, label, builtin) values
  ('worker', 'Worker', true), ('reviewer', 'Reviewer', true), ('scout', 'Scout', true),
  ('chief_of_staff', 'Chief of staff', true), ('observer', 'Observer', true);

-- worker, reviewer and scout are offered the same actions; what differs between them is checked inside the database functions
insert into public.role_permissions (role, permission)
select r, p from unnest(array['worker', 'reviewer', 'scout']) r, unnest(array[
    'add_list_template', 'add_note', 'ask_owner', 'check_entry', 'claim_task', 'collect_project_key', 'create_task',
    'file_capability_report', 'flag_needs_human', 'get_capability_prompt', 'get_rules', 'get_task', 'hand_off_comment',
    'heartbeat', 'list_entries', 'list_memory', 'list_projects', 'list_tasks', 'log_entry', 'my_brief', 'my_list_templates',
    'propose_picture', 'propose_rule', 'propose_system_memory', 'read_entry', 'read_memory', 'release_task', 'reopen_task',
    'reply_comment', 'request_project_access', 'request_to_join', 'rule_history', 'search_knowledge', 'set_plan', 'set_status',
    'submit_proposal', 'submit_sprint_report', 'update_list_template', 'write_memory']) p;

insert into public.role_permissions (role, permission)
select 'chief_of_staff', p from unnest(array[
    'add_list_item', 'add_list_template', 'add_note', 'ask_owner', 'brief_facts', 'capability_changes', 'capability_status',
    'check_entry', 'chief_answer', 'claim_task', 'collect_project_key', 'create_project', 'create_sub_bot', 'create_task',
    'dispute_capability', 'file_capability_report', 'file_pasted_capability_report', 'flag_needs_human', 'get_capability_prompt',
    'get_rules', 'get_task', 'hand_off_comment', 'heartbeat', 'limits_overview', 'list_bots', 'list_capabilities', 'list_entries',
    'list_memory', 'list_memory_proposals', 'list_projects', 'list_schedules', 'list_tasks', 'log_entry', 'mark_brief_read',
    'my_brief', 'my_list_templates', 'open_lists', 'pause_bot', 'project_status', 'propose_picture', 'propose_rule',
    'propose_sprint', 'propose_system_memory', 'prove_capability', 'read_entry', 'read_memory', 'relay_to_owner', 'release_task',
    'reopen_task', 'reply_comment', 'request_capability_reports', 'request_project_access', 'review_memory_proposal',
    'review_task', 'rule_history', 'search_knowledge', 'set_bot_limits', 'set_limit_switch', 'set_plan', 'set_project_pace',
    'set_schedule', 'set_status', 'standup_facts', 'submit_daily_brief', 'submit_proposal', 'submit_sprint_report', 'update_bot',
    'update_list_template', 'update_task', 'usage_overview', 'usage_owner_answer', 'waiting_on', 'write_memory']) p;

insert into public.role_permissions (role, permission)
select 'observer', p from unnest(array[
    'get_rules', 'get_task', 'list_entries', 'list_projects', 'list_tasks', 'my_brief', 'observer_overview', 'read_entry',
    'rule_history', 'search_knowledge']) p;

-- may this bot's role run this action? (paused bots and the finer rules inside each action are checked where they are today)
create function public.can(p_bot uuid, p_permission text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.bots b join public.role_permissions r on r.role = b.role
    where b.id = p_bot and r.permission = p_permission)
$$;
revoke all on function public.can(uuid, text) from public, anon, authenticated;
grant execute on function public.can(uuid, text) to service_role;
