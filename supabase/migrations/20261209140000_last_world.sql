-- The world each person last played (opened with a village of their own there, or a child's they look after), so a
-- new device, a new app install or a new address opens it again instead of the default world. The game writes it
-- each time it opens such a world and reads it only when the device has no world of its own yet.
create table if not exists public.last_worlds (
  user_id    uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  world      text not null references public.worlds(seed) on delete cascade,
  updated_at timestamptz not null default now()
);
alter table public.last_worlds enable row level security;
drop policy if exists "own last world" on public.last_worlds;
create policy "own last world" on public.last_worlds
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
revoke all on public.last_worlds from anon;

-- to start, each person's last world is where they last did something (not the server's own ledger and tick events)
-- with a village there or one they look after
insert into public.last_worlds (user_id, world, updated_at)
select distinct on (e.user_id) e.user_id, e.world, e.created_at
from public.events e
join public.worlds w on w.seed = e.world
where e.user_id is not null and e.kind not in ('ledger', 'tick')
  and (exists (select 1 from public.player_owners o where o.user_id = e.user_id and o.world = e.world)
    or exists (select 1 from public.player_guardians g where g.guardian_id = e.user_id and g.world = e.world))
order by e.user_id, e.created_at desc
on conflict (user_id) do nothing;
