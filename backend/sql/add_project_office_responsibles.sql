-- Add site-level back office and project office assignments.
-- Safe to run more than once.

alter table public.projects
  add column if not exists back_office_responsible_id uuid references public.users(id);

alter table public.projects
  add column if not exists project_office_head_id uuid references public.users(id);

notify pgrst, 'reload schema';
