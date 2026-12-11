-- Once a task is returned for correction or updation, hide the Updation action
-- on every later verification cycle. Safe to re-run.

alter table public.tasks
  add column if not exists task_events jsonb not null default '[]'::jsonb;

alter table public.tasks
  add column if not exists sent_for_verification_at timestamptz;

alter table public.tasks
  add column if not exists first_sent_for_verification_at timestamptz;

alter table public.tasks
  add column if not exists updation_allowed boolean not null default true;

update public.tasks
set first_sent_for_verification_at = sent_for_verification_at
where first_sent_for_verification_at is null
  and sent_for_verification_at is not null;

update public.tasks as task
set updation_allowed = false
where task.updation_allowed
  and (
    task.sent_for_verification_at > task.first_sent_for_verification_at
    or exists (
      select 1
      from jsonb_array_elements(
        case
          when jsonb_typeof(task.task_events) = 'array' then task.task_events
          else '[]'::jsonb
        end
      ) as events(event)
      where event->>'action' in ('updation', 'correction', 'verification_rejected')
    )
  );

notify pgrst, 'reload schema';
