-- One habit and task tracker per person, everywhere: the worlds and their villages are a layer on top
-- (src/server/ledger.ts).
--
-- task_ledgers: a person's task list (their days' tasks and habits, their habits, freezes and unspent actions), kept by
-- the game server for people with villages in more than one world and set on each of their villages. Only the
-- server reads or writes it. (With one world, the village's own list is the person's.)
create table if not exists public.task_ledgers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  ledger jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.task_ledgers enable row level security; -- no policies: the service role only
revoke all on public.task_ledgers from anon, authenticated;

-- task_names: the names a person gives their tasks, by day and slot: theirs in every world (they used to be kept per
-- village, in task_labels, which still holds the names for the tasks of villages a parent looks after).
create table if not exists public.task_names (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  date       date not null,
  slot       smallint not null check (slot between 0 and 9),
  text       text not null default '' check (char_length(text) <= 200),
  updated_at timestamptz not null default now(),
  primary key (user_id, date, slot)
);
alter table public.task_names enable row level security;
create policy "own task names" on public.task_names
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
revoke all on public.task_names from anon;
alter publication supabase_realtime add table public.task_names;

-- the names for each person's own villages' tasks move over to them (task_labels is keyed by village: its owner is
-- the person; where they named a day's task in two worlds, the newest name wins). Villages a parent looks after keep
-- their names in task_labels, where parent and child both edit them.
insert into public.task_names (user_id, date, slot, text, updated_at)
select distinct on (o.user_id, l.date, l.slot) o.user_id, l.date, l.slot, l.text, l.updated_at
from public.task_labels l
join public.player_owners o on o.player_id = l.player_id
where l.text <> ''
  and not exists (select 1 from public.player_guardians g where g.player_id = l.player_id)
order by o.user_id, l.date, l.slot, l.updated_at desc
on conflict (user_id, date, slot) do nothing;
