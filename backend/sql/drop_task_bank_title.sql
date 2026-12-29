-- Remove unused `title` (Task Name) column from public.task_bank
-- Run once in Supabase → SQL Editor → Run. Safe to re-run.

alter table public.task_bank
  drop column if exists title;

notify pgrst, 'reload schema';
