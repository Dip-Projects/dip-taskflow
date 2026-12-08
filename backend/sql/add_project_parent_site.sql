-- Add explicit parent/child site relationships. Run before deploying code that reads parent_site_id.
alter table public.projects
  add column if not exists parent_site_id uuid
  references public.projects(id) on delete set null;

create index if not exists idx_projects_parent_site_id
  on public.projects(parent_site_id);

do $$
declare
  parent_id uuid;
  gopal_site_id uuid;
  diamond_site_id uuid;
begin
  select id into strict parent_id
  from public.projects
  where lower(trim(regexp_replace(
    regexp_replace(name, '[^a-zA-Z0-9]+', ' ', 'g'),
    '\s+project\s*$', '', 'i'
  ))) = 'cosmic pv power limited 1 1 gw plant mp';

  select id into strict gopal_site_id
  from public.projects
  where lower(trim(regexp_replace(
    regexp_replace(name, '[^a-zA-Z0-9]+', ' ', 'g'),
    '\s+project\s*$', '', 'i'
  ))) = 'mp cosmic gopal builders';

  select id into strict diamond_site_id
  from public.projects
  where lower(trim(regexp_replace(
    regexp_replace(name, '[^a-zA-Z0-9]+', ' ', 'g'),
    '\s+project\s*$', '', 'i'
  ))) = 'mp cosmic diamond developers';

  if parent_id in (gopal_site_id, diamond_site_id) then
    raise exception 'A sub-site cannot be its own parent';
  end if;

  update public.projects
  set parent_site_id = parent_id
  where id in (gopal_site_id, diamond_site_id);
end
$$;

notify pgrst, 'reload schema';
