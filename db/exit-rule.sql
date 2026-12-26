-- Page-exit rule and timed publishing.
-- cancel_at: the attempt is cancelled at this many page exits (0 = never). publish_at: results are published then, once everything is marked.
alter table exam add column if not exists cancel_at int not null default 0;
alter table exam add column if not exists publish_at timestamptz;
alter table attempts add column if not exists exits_forgiven int not null default 0;
alter table attempts drop constraint if exists attempts_submit_kind_check;
alter table attempts add constraint attempts_submit_kind_check check (submit_kind in ('manual','auto','cancelled'));

-- Exits that count. A departure still open counts only after a minute, so a page refresh is never mistaken for one.
create or replace function counted_exits(a uuid) returns int language sql stable as $$
  select greatest(0, count(*)::int - (select exits_forgiven from attempts where id = a)) from events
   where attempt_id = a and type = 'page_exit' and (returned_at is not null or departed_at < clock_timestamp() - interval '60 seconds');
$$;

create or replace function cancel_if_left(a uuid) returns boolean language plpgsql as $$
declare lim int; n int; sid text;
begin
  select cancel_at into lim from exam;
  if lim = 0 then return false; end if;
  n := counted_exits(a);
  if n < lim then return false; end if;
  if not close_attempt(a, 'cancelled') then return false; end if;
  update attempts t set review_status = 'disqualified', review_note = format('Cancelled automatically: left the examination page %s times.', n),
         reviewed_by = 'Portal rule', reviewed_at = now()
    from participants p where t.id = a and p.id = t.participant_id returning p.student_id into sid;
  insert into audit (actor, action, detail) values ('Portal rule', 'Attempt cancelled', jsonb_build_object('student', sid, 'exits', n));
  return true;
end $$;

create or replace function finalize_expired() returns int language plpgsql as $$
declare r record; n int := 0;
begin
  for r in select id, deadline from attempts where submitted_at is null for update skip locked loop
    if cancel_if_left(r.id) then n := n + 1;
    elsif r.deadline <= clock_timestamp() then
      if close_attempt(r.id, 'auto') then n := n + 1; end if;
    end if;
  end loop;
  update exam set published_at = now() where published_at is null and publish_at <= now() and closes_at <= now()
    and not exists (select 1 from attempts a join participants p on p.id = a.participant_id where not p.is_test and a.submitted_at is null)
    and not exists (select 1 from attempt_questions q join attempts a on a.id = q.attempt_id join participants p on p.id = a.participant_id where not p.is_test and q.score is null);
  if found then insert into audit (actor, action) values ('Portal timer', 'Results published'); end if;
  delete from sessions where expires_at < now();
  delete from throttle where at < now() - interval '1 day';
  return n;
end $$;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke execute on all functions in schema public from public, anon, authenticated;
  end if;
end $$;
