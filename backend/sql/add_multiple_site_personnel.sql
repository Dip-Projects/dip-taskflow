-- Add multi-person site personnel lists while preserving the original single-ID columns.

alter table public.projects
  add column if not exists team_leader_ids uuid[] not null default '{}';

alter table public.projects
  drop column if exists site_incharge_ids;

update public.projects
set team_leader_ids = array[team_leader_id]
where cardinality(team_leader_ids) = 0
  and team_leader_id is not null;

notify pgrst, 'reload schema';
