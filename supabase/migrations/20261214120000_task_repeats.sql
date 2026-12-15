-- task_repeats: a person's recurring tasks (every day, a weekday every week, or the nth weekday of the month), with
-- the days they skipped or moved one (src/app/repeats.ts), and their running to-do list (src/app/todos.ts): like task
-- names, private and theirs in every world. One row per person, each list as JSON.
create table if not exists public.task_repeats (
  user_id    uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  rules      jsonb not null default '[]'::jsonb check (jsonb_typeof(rules) = 'array' and pg_column_size(rules) < 65536),
  todos      jsonb not null default '[]'::jsonb check (jsonb_typeof(todos) = 'array' and pg_column_size(todos) < 262144),
  updated_at timestamptz not null default now()
);
alter table public.task_repeats enable row level security;
create policy "own task repeats" on public.task_repeats
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
revoke all on public.task_repeats from anon;
alter publication supabase_realtime add table public.task_repeats;
