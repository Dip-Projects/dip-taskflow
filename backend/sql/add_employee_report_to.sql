-- Employee "reports to" links: Site Incharge / Project Manager / Site Co-ordinator.
-- Supabase -> SQL Editor -> Run. Safe to re-run.

alter table public.users
  add column if not exists site_incharge_id    uuid references public.users(id),
  add column if not exists project_manager_id  uuid references public.users(id),
  add column if not exists site_coordinator_id uuid references public.users(id);

notify pgrst, 'reload schema';
