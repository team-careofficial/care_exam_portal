-- Winners shown on the home page, e.g. ["First name", "Second name", "Third name"]. Null hides them and shows the examination.
alter table exam add column if not exists winners jsonb;
