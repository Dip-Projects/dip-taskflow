-- Store admin-assigned effort on recurring tasks and completion timing on each occurrence.
alter table public.recurring_tasks
  add column if not exists completion_duration_minutes integer
    check (completion_duration_minutes is null or completion_duration_minutes > 0);

alter table public.recurring_task_instances
  add column if not exists started_at timestamptz,
  add column if not exists duration_minutes integer,
  add column if not exists work_due_at timestamptz;

notify pgrst, 'reload schema';
