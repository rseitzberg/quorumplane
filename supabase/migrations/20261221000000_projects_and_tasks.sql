-- Phase 0: the two tables everything else hangs off.
-- Row Level Security is on from the start. No policies are defined here, so the
-- public (anon) and signed-in (authenticated) roles see nothing; only the
-- service role, which bypasses RLS, can read or write. Later migrations add
-- the policies each deployment needs (for example read-only select on the demo).

create table public.projects (
  id                    uuid primary key default gen_random_uuid(),
  name                  text not null check (length(btrim(name)) > 0),
  area                  text,
  goal                  text,
  lane_bots             text[] not null default '{}',
  state                 text not null default 'open'
                        check (state in ('open', 'focus', 'parked', 'closed')),
  last_touched          timestamptz not null default now(),
  weekly_background_cap integer check (weekly_background_cap is null or weekly_background_cap >= 0),
  claude_project_link   text,
  repo_link             text,
  created_at            timestamptz not null default now()
);

create table public.tasks (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid references public.projects (id) on delete set null,
  title         text not null check (length(btrim(title)) > 0),
  details       text,
  kind          text,
  level         text not null default 'project' check (level in ('personal', 'project')),
  status        text not null default 'inbox'
                check (status in ('inbox', 'next', 'doing', 'review', 'done',
                                  'blocked', 'waiting', 'someday', 'dropped')),
  owner         text,
  claimed_by    text,
  claim_expires timestamptz,
  depends_on    uuid[] not null default '{}',
  done_test     text,
  needs_human   boolean not null default false,
  due           date,
  priority      integer not null default 0,
  retries       integer not null default 0 check (retries >= 0),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index tasks_project_status_idx on public.tasks (project_id, status);

alter table public.projects enable row level security;
alter table public.tasks    enable row level security;
