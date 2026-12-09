-- After a deploy the game server's rules fingerprint changes, but each world's saved state still carries the old
-- one until its next action, so clients wrongly show "Reload for the update". The hourly tick calls this to put
-- the current fingerprint on a world's state (no event, the count n stays as it is).
create or replace function public.restamp_rules(p_world text, p_rules text) returns void
language sql security definer set search_path = public as $$
  update world_state set state = jsonb_set(state, '{rules}', to_jsonb(p_rules))
  where world = p_world and state->>'rules' is distinct from p_rules
$$;
revoke all on function public.restamp_rules(text, text) from public, anon, authenticated;
grant execute on function public.restamp_rules(text, text) to service_role;
