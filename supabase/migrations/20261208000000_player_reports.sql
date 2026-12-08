-- Reporting a player (App Store guideline 1.2: players see each other's names).
--  * Any member of a world can report another player there, with a short reason. Reports are kept here and only
--    the world's admins can read them; they arrive live (realtime), so an admin with the game open hears at once,
--    and anyone else sees them the next time they open it.
--  * An admin deals with a report by renaming the player (admins may now rename any player in their world) or
--    by talking to them, then marks it handled.
--  * The reporter is kept so admins can follow up; deleting their account keeps the report but forgets them.

create table if not exists public.player_reports (
  id          bigint generated always as identity primary key,
  world       text not null references public.worlds(seed) on delete cascade,
  player_id   text not null,
  -- the name they had when reported (they may rename, or be renamed)
  player_name text not null default '',
  reporter    uuid references auth.users(id) on delete set null,
  reason      text not null check (char_length(reason) between 1 and 500),
  created_at  timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id) on delete set null
);
create index if not exists player_reports_open on public.player_reports (world, resolved_at);
alter table public.player_reports enable row level security;

drop policy if exists "admins read reports" on public.player_reports;
create policy "admins read reports" on public.player_reports for select to authenticated using (public.is_admin(world));
-- no insert/update policies: writes go through the functions below

create or replace function public.report_player(p_world text, p_player text, p_name text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in to report a player'; end if;
  if not exists (select 1 from world_members where world = p_world and user_id = uid) then
    raise exception 'Only players in this world can report';
  end if;
  if exists (select 1 from player_owners where world = p_world and player_id = p_player and user_id = uid) then
    raise exception 'That''s you';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) = 0 then raise exception 'Say what''s wrong'; end if;
  if (select count(*) from player_reports where reporter = uid and created_at > now() - interval '1 day') >= 10 then
    raise exception 'That''s a lot of reports for one day: try again tomorrow, or email support';
  end if;
  insert into player_reports (world, player_id, player_name, reporter, reason)
  values (p_world, p_player, left(coalesce(p_name, ''), 60), uid, left(btrim(p_reason), 500));
end $$;

create or replace function public.resolve_report(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  update player_reports set resolved_at = now(), resolved_by = auth.uid()
  where id = p_id and resolved_at is null and public.is_admin(world);
  if not found then raise exception 'No open report like that in a world you look after'; end if;
end $$;

revoke all on function public.report_player(text, text, text, text) from public, anon;
revoke all on function public.resolve_report(bigint) from public, anon;
grant execute on function public.report_player(text, text, text, text) to authenticated;
grant execute on function public.resolve_report(bigint) to authenticated;

alter publication supabase_realtime add table public.player_reports;

-- admins may rename any player in their world (to deal with a reported name)
create or replace function public.may_act(p_world text, p_user uuid, p_player text, p_kind text) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when p_user is null then p_kind in ('tick', 'roads')
    when not exists (select 1 from world_members m where m.world = p_world and m.user_id = p_user) then false
    when p_kind = 'join' then not exists (select 1 from player_owners o where o.world = p_world and o.player_id = p_player)
    else
      (exists (select 1 from player_owners o where o.world = p_world and o.player_id = p_player and o.user_id = p_user)
        and (p_kind not in ('progress', 'habit', 'habitAdd', 'habitRemove', 'habitGoal', 'drink', 'freeze')
             or not exists (select 1 from player_guardians g where g.world = p_world and g.player_id = p_player)))
      or (exists (select 1 from player_guardians g where g.world = p_world and g.player_id = p_player and g.guardian_id = p_user)
        and p_kind in ('progress', 'habit', 'habitAdd', 'habitRemove', 'habitGoal', 'drink', 'freeze', 'rename'))
      or (p_kind = 'rename' and exists (select 1 from world_admins a where a.world = p_world and a.user_id = p_user))
  end
$$;
revoke all on function public.may_act(text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.may_act(text, uuid, text, text) to service_role;
