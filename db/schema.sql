-- C.A.R.E Exam Portal: schema. Safe to run once on an empty database.
begin;

create table exam (
  id int primary key default 1 check (id = 1),
  title text not null default 'Robotics Olympiad 2026',
  organizer text not null default 'Science Spark',
  opens_at timestamptz,
  closes_at timestamptz,
  duration_min int not null default 30 check (duration_min between 5 and 300),
  strong_at int not null default 2 check (strong_at >= 1),
  flag_at int not null default 3 check (flag_at >= 1),
  support text not null default '',
  show_feedback boolean not null default true,
  published_at timestamptz,
  check (closes_at is null or opens_at is null or closes_at > opens_at)
);

create table participants (
  id int generated always as identity primary key,
  student_id text not null unique,
  name text not null,
  email text not null default '',
  code_hash text not null,
  is_test boolean not null default false
);

create table questions (
  id int generated always as identity primary key,
  section text not null check (section in ('mcq','short','problem')),
  slot int not null check (slot > 0),
  variant text not null,
  topic text not null,
  difficulty text not null check (difficulty in ('easy','medium','hard')),
  marks numeric(5,2) not null check (marks > 0),
  prompt text not null,
  code text,
  options jsonb,
  correct int,
  model_answer text not null default '',
  rubric text,
  active boolean not null default true,
  unique (slot, variant),
  check ((section = 'mcq') = (options is not null and correct is not null))
);

create table attempts (
  id uuid primary key default gen_random_uuid(),
  participant_id int not null unique references participants(id) on delete cascade,
  started_at timestamptz not null default now(),
  deadline timestamptz not null,
  submitted_at timestamptz,
  submit_kind text check (submit_kind in ('manual','auto')),
  last_seen timestamptz not null default now(),
  current_q int not null default 1,
  review_status text not null default 'none' check (review_status in ('none','cleared','concern','withheld','disqualified')),
  review_note text not null default '',
  reviewed_by text,
  reviewed_at timestamptz
);

create table attempt_questions (
  attempt_id uuid not null references attempts(id) on delete cascade,
  pos int not null,
  question_id int not null references questions(id),
  opt_order int[],
  choice int,                       -- original option index, never sent to students
  answer text not null default '',
  flagged boolean not null default false,
  seq bigint not null default 0,
  answered_at timestamptz,
  score numeric(5,2),
  feedback text not null default '',
  graded_by text,
  graded_at timestamptz,
  primary key (attempt_id, pos),
  unique (attempt_id, question_id)
);

create table events (
  id uuid primary key,
  attempt_id uuid not null references attempts(id) on delete cascade,
  type text not null,
  source text not null default '',
  departed_at timestamptz not null,
  returned_at timestamptz,
  duration_ms int,
  estimated boolean not null default false,
  question int,
  remaining_s int,
  received_at timestamptz not null default now()
);
create index on events (attempt_id, departed_at);

create table sessions (
  token_hash text primary key,
  role text not null check (role in ('student','admin')),
  participant_id int references participants(id) on delete cascade,
  actor text,
  expires_at timestamptz not null
);
create table throttle (key text not null, at timestamptz not null default now());
create index on throttle (key, at);
create table audit (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor text not null,
  action text not null,
  detail jsonb not null default '{}'
);

-- Marks MCQs and gives 0 to blank written answers. Written answers stay NULL until an examiner marks them.
create function grade_attempt(a uuid) returns void language sql as $$
  update attempt_questions aq
     set score = case when q.section = 'mcq' then (case when aq.choice = q.correct then q.marks else 0 end)
                      when btrim(aq.answer) = '' then 0
                      when aq.graded_by = 'system' then null
                      else aq.score end,
         graded_by = case when q.section = 'mcq' or btrim(aq.answer) = '' then 'system'
                          when aq.graded_by = 'system' then null else aq.graded_by end
    from questions q where q.id = aq.question_id and aq.attempt_id = a;
$$;

create function close_attempt(a uuid, kind text) returns boolean language plpgsql as $$
declare t timestamptz;
begin
  update attempts set submit_kind = kind,
         submitted_at = case when kind = 'auto' then deadline else clock_timestamp() end
   where id = a and submitted_at is null returning submitted_at into t;
  if t is null then return false; end if;
  update events set returned_at = greatest(t, departed_at), estimated = true,
         duration_ms = extract(epoch from greatest(t, departed_at) - departed_at) * 1000
   where attempt_id = a and returned_at is null;
  perform grade_attempt(a);
  return true;
end $$;

-- Submits every attempt whose time is over, even if the browser is closed.
create function finalize_expired() returns int language plpgsql as $$
declare r record; n int := 0;
begin
  for r in select id from attempts where submitted_at is null and deadline <= clock_timestamp() for update skip locked loop
    if close_attempt(r.id, 'auto') then n := n + 1; end if;
  end loop;
  delete from sessions where expires_at < now();
  delete from throttle where at < now() - interval '1 day';
  return n;
end $$;

create view attempt_stats with (security_invoker = true) as
select a.id as attempt_id,
  count(*) filter (where e.type = 'page_exit')::int as exits,
  coalesce(sum(e.duration_ms) filter (where e.type = 'page_exit'), 0)::float8 as away_ms,
  coalesce(max(e.duration_ms) filter (where e.type = 'page_exit'), 0)::float8 as longest_ms,
  count(*) filter (where e.type = 'focus_loss')::int as focus_losses,
  count(*) filter (where e.type = 'refresh')::int as refreshes,
  count(*) filter (where e.type in ('offline','heartbeat_gap'))::int as interruptions,
  count(*) filter (where e.type in ('copy','cut','paste'))::int as clipboard,
  count(*) filter (where e.type = 'duplicate_session')::int as duplicates,
  count(*) filter (where e.type = 'fullscreen_exit')::int as fullscreen_exits
from attempts a left join events e on e.attempt_id = a.id group by a.id;

insert into exam default values;

-- Lock everything against the public Supabase API. Only the server connection can read or write.
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public'
    and tablename in ('exam','participants','questions','attempts','attempt_questions','events','sessions','throttle','audit') loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on all tables in schema public from anon, authenticated;
    revoke execute on all functions in schema public from public, anon, authenticated;
  end if;
end $$;
commit;
