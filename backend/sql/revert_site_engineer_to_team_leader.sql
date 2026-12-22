do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'projects'
      and column_name = 'team_leader_id'
  ) and exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'projects'
      and column_name = 'site_engineer_id'
  ) then
    update public.projects
    set team_leader_id = coalesce(team_leader_id, site_engineer_id);
  elsif not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'projects'
      and column_name = 'team_leader_id'
  ) and exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'projects'
      and column_name = 'site_engineer_id'
  ) then
    alter table public.projects rename column site_engineer_id to team_leader_id;
  elsif not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'projects'
      and column_name = 'team_leader_id'
  ) then
    alter table public.projects
      add column team_leader_id uuid references public.users(id);
  end if;
end $$;

notify pgrst, 'reload schema';
