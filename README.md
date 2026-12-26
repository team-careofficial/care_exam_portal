# C.A.R.E Exam Portal

Online examination portal by Team C.A.R.E. First event: Robotics Olympiad 2026, organized by Science Spark.

Next.js, TypeScript and PostgreSQL (Supabase). Students and administrators never talk to the database directly: every request goes through the server, and Row Level Security with no policies closes the public Supabase API.

## Private files

Never commit participants, unique IDs or questions with answers. They live in `setup-private.sql` and the unique-ID sheet, which are delivered separately. `.gitignore` blocks these names. Keep the repository private anyway.

## Deploy

1. **Supabase**: create a project. Open SQL Editor, paste all of `setup-private.sql`, and run it once. It creates the tables, 90 questions, the participants and 3 test accounts.
2. In a new query, run `db/cron.sql`. It submits expired attempts every minute. Without it, they are submitted when anyone next opens the site. The deadline is enforced either way.
3. **Supabase > Connect > Transaction pooler**: copy the connection string (port 6543) and put your database password in it.
4. **Vercel**: import this repository. Add two environment variables: `DATABASE_URL` (step 3) and `ADMIN_PASSWORD` (12 characters or more). `vercel.json` runs the server in Dublin (`dub1`), next to the live Supabase project (Ireland). Change it if the database moves.
5. Open `/admin`. The date, times and duration are already set by the SQL file. Change them in Settings if needed.
6. Rehearse on `/exam?test` with a test account on an iPhone and an Android phone. Then open the participant and choose Reset test account.

## Examination day

- Overview shows who is writing, and when each browser last sent a signal.
- Power or internet failure: open the participant, then Give extra time. If the paper was already submitted, this reopens it.
- Lost unique ID: open the participant, then New unique ID.
- After closing: Grading, then check flagged participants, then Results > Publish.
- Backup: download Full result sheet and Activity log from Results. The free Supabase plan may not include backups you can restore.

## After the event

Run `db/winners.sql`, then set `exam.winners` to the names in order. The home page shows the winners, and `/exam` closes. Certificates stay on `/result`.

## How it works

- **Sets**: 30 slots, each with 3 versions of equal topic, difficulty and marks. A student gets one version per slot. The server picks the set that overlaps least with earlier sets. Question and option order are saved with the attempt.
- **Time**: the deadline is stored in the database at the start. The browser only displays it.
- **Autosave**: each answer has a sequence number, so a late packet cannot overwrite a newer answer. Unsent answers stay on the device and are sent on reconnection, if time remains.
- **Activity**: blur, visibilitychange and pagehide from one departure are merged into one record. Durations are "confirmed" when the page saw both ends, otherwise "estimated".
- **Ranking**: highest total first, and equal totals share a rank (1, 1, 3). Activity never changes marks.

## Limits

- Browser activity is reported by the student's own browser. It can be incomplete or manipulated. It cannot show which app was opened, screenshots, or a second device.
- iPhone Safari does not offer fullscreen for web pages. Everything else works without it.
- All administrators share one password. The name typed at sign-in is what the audit log shows.

## Tests

`npm test` runs end-to-end API tests with 22 simulated students. It erases attempts, so it refuses any database that is not local. See the top of `tests/exam.test.mjs`.
