-- The nomad world (src/world/modes.ts, src/game/nomad.ts): wagon trains crossing a long strip of land from west
-- to east, for a small party. Anyone can look; only the family world's admins are in it to start with, and they
-- bring the others in with invite links (Share on a hex). Its season started on Sunday 6 December 2026 (it opened on the 8th).
insert into public.worlds (seed, public, closed, season_start) values ('quex-nomad-1', true, true, date '2026-12-06')
on conflict (seed) do update set public = true, closed = true;
insert into public.world_admins (world, user_id)
select 'quex-nomad-1', user_id from public.world_admins where world = 'quex-season-1'
on conflict do nothing;
insert into public.world_members (world, user_id)
select 'quex-nomad-1', user_id from public.world_admins where world = 'quex-season-1'
on conflict do nothing;
