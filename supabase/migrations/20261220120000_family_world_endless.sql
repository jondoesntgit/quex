-- The family world goes on with no last day (its players asked), and stays closed to newcomers: only those already
-- in it (and people its admins let in) can play. See ENDLESS_WORLDS in src/app/worlds.ts.
update public.worlds set closed = true where seed = 'quex-season-1';
