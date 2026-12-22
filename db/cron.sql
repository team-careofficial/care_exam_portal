-- Supabase only: submits expired attempts every minute, even if nobody has the site open.
create extension if not exists pg_cron;
select cron.schedule('finalize-expired-exams', '* * * * *', 'select public.finalize_expired()');
