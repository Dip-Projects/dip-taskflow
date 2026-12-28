-- Add per-site deliverable assignments used by the Add/Edit Site form.
-- Safe to run more than once.

create table if not exists public.project_deliverables (
  id uuid primary key default gen_random_uuid(),
  name text unique not null,
  created_at timestamptz not null default now()
);
alter table public.project_deliverables enable row level security;
grant all on public.project_deliverables to service_role;

create table if not exists public.project_deliverable_assignments (
  project_id uuid not null references public.projects(id) on delete cascade,
  deliverable_id uuid not null references public.project_deliverables(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  frequency text,
  frequency_days text,
  start_date date,
  end_date date,
  task_description text,
  recurring_task_id uuid references public.recurring_tasks(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (project_id, deliverable_id, user_id)
);

alter table public.project_deliverable_assignments add column if not exists frequency text;
alter table public.project_deliverable_assignments add column if not exists frequency_days text;
alter table public.project_deliverable_assignments add column if not exists start_date date;
alter table public.project_deliverable_assignments add column if not exists end_date date;
alter table public.project_deliverable_assignments add column if not exists task_description text;
alter table public.project_deliverable_assignments
  add column if not exists recurring_task_id uuid references public.recurring_tasks(id) on delete set null;

alter table public.recurring_tasks
  drop constraint if exists recurring_tasks_frequency_check;
alter table public.recurring_tasks
  add constraint recurring_tasks_frequency_check
  check (frequency in (
    'Daily',
    'Weekly',
    'Monthly',
    'Yearly',
    'Within 1.5 month of project start'
  ));

alter table public.task_types add column if not exists is_default boolean not null default true;
insert into public.task_types (name, is_default)
values ('Deliverable', false)
on conflict (name) do nothing;

create or replace function public.save_project_deliverable_assignments(
  p_project_id uuid,
  p_assigned_by uuid,
  p_task_type_id uuid,
  p_assignments jsonb
)
returns void
language plpgsql
security invoker
as $$
declare
  assignment record;
  recurring_id uuid;
  project_start_date date;
  assignment_start_date date;
  assignment_end_date date;
begin
  if jsonb_typeof(p_assignments) is distinct from 'array' then
    raise exception 'Deliverable assignments must be a JSON array';
  end if;

  if jsonb_array_length(p_assignments) > 0 and p_task_type_id is null then
    raise exception 'Deliverable task type is required';
  end if;

  select p.start_date
  into project_start_date
  from public.projects p
  where p.id = p_project_id;

  update public.recurring_tasks task
  set is_active = false
  from public.project_deliverable_assignments current_assignment
  where current_assignment.project_id = p_project_id
    and current_assignment.recurring_task_id = task.id
    and not exists (
      select 1
      from jsonb_to_recordset(p_assignments) as selected(deliverable_id uuid, user_id uuid)
      where selected.deliverable_id = current_assignment.deliverable_id
        and selected.user_id = current_assignment.user_id
    );

  delete from public.project_deliverable_assignments current_assignment
  where current_assignment.project_id = p_project_id
    and not exists (
      select 1
      from jsonb_to_recordset(p_assignments) as selected(deliverable_id uuid, user_id uuid)
      where selected.deliverable_id = current_assignment.deliverable_id
        and selected.user_id = current_assignment.user_id
    );

  for assignment in
    select *
    from jsonb_to_recordset(p_assignments) as item(
      deliverable_id uuid,
      user_id uuid,
      frequency text,
      frequency_days text,
      start_date date,
      end_date date,
      task_description text
    )
  loop
    if assignment.frequency is null
      or assignment.frequency not in (
        'Daily',
        'Weekly',
        'Monthly',
        'Within 1.5 month of project start'
      ) then
      raise exception 'The selected deliverable frequency is not supported';
    end if;
    assignment_start_date := assignment.start_date;
    assignment_end_date := assignment.end_date;
    if assignment.frequency = 'Within 1.5 month of project start' then
      if project_start_date is null then
        raise exception 'Set the project start date before assigning this frequency';
      end if;
      assignment_start_date := project_start_date;
      assignment_end_date := project_start_date + 45;
    end if;
    if assignment_start_date is null
      or (assignment_end_date is not null and assignment_end_date < assignment_start_date)
      or nullif(trim(assignment.task_description), '') is null then
      raise exception 'Each recurring deliverable needs a description and valid active dates';
    end if;
    if assignment.frequency = 'Weekly' then
      if coalesce(assignment.frequency_days, '') !~ '^[0-6](,[0-6])*$'
        and coalesce(assignment.frequency_days, '') !~ '^days:[0-6](,[0-6])*;interval:(7|15)$'
        and coalesce(assignment.frequency_days, '') !~ '^every:[1-9][0-9]{0,9}$' then
        raise exception 'Weekly deliverables need valid weekdays and a 7- or 15-day interval';
      end if;
      if coalesce(assignment.frequency_days, '') ~ '^every:[1-9][0-9]{0,9}$' then
        if substring(assignment.frequency_days from 7)::bigint > 2147483647 then
          raise exception 'Weekly interval must be no greater than 2147483647 days';
        end if;
      end if;
    end if;
    if assignment.frequency = 'Monthly' then
      if coalesce(assignment.frequency_days, '') !~ '^[0-9]{1,2}(-[0-9]{1,2})?$' then
        raise exception 'Monthly deliverables need a valid day or day range';
      end if;
      if split_part(assignment.frequency_days, '-', 1)::integer < 1
        or split_part(assignment.frequency_days, '-', 1)::integer > 31
        or coalesce(nullif(split_part(assignment.frequency_days, '-', 2), '')::integer,
                    split_part(assignment.frequency_days, '-', 1)::integer) < split_part(assignment.frequency_days, '-', 1)::integer
        or coalesce(nullif(split_part(assignment.frequency_days, '-', 2), '')::integer,
                    split_part(assignment.frequency_days, '-', 1)::integer) > 31 then
        raise exception 'Monthly deliverable days must be between 1 and 31';
      end if;
    end if;

    recurring_id := null;
    select current_assignment.recurring_task_id
    into recurring_id
    from public.project_deliverable_assignments current_assignment
    where current_assignment.project_id = p_project_id
      and current_assignment.deliverable_id = assignment.deliverable_id
      and current_assignment.user_id = assignment.user_id;

    if exists (
      select 1
      from public.project_deliverables deliverable
      where deliverable.id = assignment.deliverable_id
        and regexp_replace(lower(deliverable.name), '[^a-z0-9]', '', 'g')
          in ('dpr', 'weeklyreportchecksavedata', 'weeklyreportcheckandsavedata')
    ) then
      if recurring_id is not null then
        update public.recurring_tasks
        set is_active = false
        where id = recurring_id;
      end if;
      recurring_id := null;
    elsif recurring_id is null then
      insert into public.recurring_tasks (
        project_id, task_type_id, assigned_to, assigned_by, description,
        priority, frequency, frequency_days, start_date, end_date, is_active
      ) values (
        p_project_id, p_task_type_id, assignment.user_id, p_assigned_by,
        trim(assignment.task_description), 'Medium', assignment.frequency,
        nullif(assignment.frequency_days, ''), assignment_start_date, assignment_end_date, true
      )
      returning id into recurring_id;
    else
      update public.recurring_tasks
      set project_id = p_project_id,
          task_type_id = p_task_type_id,
          assigned_to = assignment.user_id,
          assigned_by = p_assigned_by,
          description = trim(assignment.task_description),
          priority = 'Medium',
          frequency = assignment.frequency,
          frequency_days = nullif(assignment.frequency_days, ''),
          start_date = assignment_start_date,
          end_date = assignment_end_date,
          is_active = true
      where id = recurring_id;
      if not found then
        insert into public.recurring_tasks (
          project_id, task_type_id, assigned_to, assigned_by, description,
          priority, frequency, frequency_days, start_date, end_date, is_active
        ) values (
          p_project_id, p_task_type_id, assignment.user_id, p_assigned_by,
          trim(assignment.task_description), 'Medium', assignment.frequency,
          nullif(assignment.frequency_days, ''), assignment_start_date, assignment_end_date, true
        )
        returning id into recurring_id;
      end if;
    end if;

    insert into public.project_deliverable_assignments (
      project_id, deliverable_id, user_id, frequency, frequency_days,
      start_date, end_date, task_description, recurring_task_id
    ) values (
      p_project_id, assignment.deliverable_id, assignment.user_id,
      assignment.frequency, nullif(assignment.frequency_days, ''),
      assignment_start_date, assignment_end_date,
      trim(assignment.task_description), recurring_id
    )
    on conflict (project_id, deliverable_id, user_id) do update set
      frequency = excluded.frequency,
      frequency_days = excluded.frequency_days,
      start_date = excluded.start_date,
      end_date = excluded.end_date,
      task_description = excluded.task_description,
      recurring_task_id = excluded.recurring_task_id;
  end loop;
end;
$$;

update public.recurring_tasks task
set is_active = false
from public.project_deliverable_assignments assignment
join public.project_deliverables deliverable on deliverable.id = assignment.deliverable_id
where assignment.recurring_task_id = task.id
  and regexp_replace(lower(deliverable.name), '[^a-z0-9]', '', 'g')
    in ('dpr', 'weeklyreportchecksavedata', 'weeklyreportcheckandsavedata');

update public.project_deliverable_assignments assignment
set recurring_task_id = null
from public.project_deliverables deliverable
where deliverable.id = assignment.deliverable_id
  and assignment.recurring_task_id is not null
  and regexp_replace(lower(deliverable.name), '[^a-z0-9]', '', 'g')
    in ('dpr', 'weeklyreportchecksavedata', 'weeklyreportcheckandsavedata');

alter table public.project_deliverable_assignments enable row level security;
grant all on public.project_deliverable_assignments to service_role;
revoke all on function public.save_project_deliverable_assignments(uuid, uuid, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.save_project_deliverable_assignments(uuid, uuid, uuid, jsonb)
  to service_role;

notify pgrst, 'reload schema';
