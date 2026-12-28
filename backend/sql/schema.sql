-- =====================================================================
-- TaskFlow / DIP Projects schema
-- Run this whole file once in Supabase → SQL Editor → New query → Run.
-- (Fresh install schema — includes verification, tickets, and corrections.)
-- =====================================================================

create extension if not exists pgcrypto;

-- ============ USERS (login + role) ============
create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  username text unique not null,
  password_hash text not null,
  full_name text not null,
  department text,
  designation text,
  role text not null check (role in ('admin', 'employee', 'head', 'client')),
  is_active boolean not null default true,
  can_verify boolean not null default false,
  can_upload_files boolean not null default false,
  can_view_all_files boolean not null default false,
  can_access_monthly_report boolean not null default false,
  created_at timestamptz not null default now()
);

-- ============ MASTER DATA (used to fill dropdowns) ============
create table if not exists departments (
  id uuid primary key default gen_random_uuid(),
  name text unique not null
);

create table if not exists projects (
  id uuid primary key default gen_random_uuid(),
  name text unique not null,
  client_name text,
  project_type text,
  location text,
  start_date date,
  expected_end_date date,
  status text default 'Planning',
  description text,
  created_at timestamptz not null default now(),
  team_leader_id uuid references users(id),
  team_leader_ids uuid[] not null default '{}',
  coordinator_id uuid references users(id),
  site_incharge_id uuid references users(id),
  back_office_responsible_id uuid references users(id),
  project_office_head_id uuid references users(id),
  parent_site_id uuid references projects(id) on delete set null
);

alter table projects add column if not exists team_leader_ids uuid[] not null default '{}';
alter table projects drop column if exists site_incharge_ids;
update projects set team_leader_ids = array[team_leader_id]
where cardinality(team_leader_ids) = 0 and team_leader_id is not null;

create index if not exists idx_projects_parent_site_id
  on projects(parent_site_id);

create table if not exists project_deliverables (
  id uuid primary key default gen_random_uuid(),
  name text unique not null,
  created_at timestamptz not null default now()
);
alter table project_deliverables enable row level security;
grant all on project_deliverables to service_role;

create table if not exists project_deliverable_assignments (
  project_id uuid not null references projects(id) on delete cascade,
  deliverable_id uuid not null references project_deliverables(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  frequency text,
  frequency_days text,
  start_date date,
  end_date date,
  task_description text,
  created_at timestamptz not null default now(),
  primary key (project_id, deliverable_id, user_id)
);

alter table project_deliverable_assignments add column if not exists frequency text;
alter table project_deliverable_assignments add column if not exists frequency_days text;
alter table project_deliverable_assignments add column if not exists start_date date;
alter table project_deliverable_assignments add column if not exists end_date date;
alter table project_deliverable_assignments add column if not exists task_description text;

alter table project_deliverable_assignments enable row level security;
grant all on project_deliverable_assignments to service_role;

create table if not exists task_types (
  id uuid primary key default gen_random_uuid(),
  name text unique not null,
  is_default boolean not null default true
);

alter table task_types add column if not exists is_default boolean not null default true;
insert into task_types (name, is_default)
values ('Deliverable', false)
on conflict (name) do nothing;

-- ============ SITE DOCUMENT FOLDERS ============
create table if not exists site_folder_types (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create unique index if not exists site_folder_types_name_lower_key
  on site_folder_types (lower(name));

insert into site_folder_types (name)
values ('Drawing'), ('Worksheet'), ('MOM'), ('Register'), ('Tendering'),
       ('Comparison'), ('Workorder'), ('Estimate')
on conflict do nothing;

create table if not exists site_documents (
  id uuid primary key default gen_random_uuid(),
  site_name text not null,
  folder_type_id uuid not null references site_folder_types(id),
  folder_type text not null,
  document_date date not null default current_date,
  info text not null default '',
  file_urls jsonb not null default '[]'::jsonb,
  uploaded_by text,
  created_at timestamptz not null default now()
);

create index if not exists site_documents_site_created_idx
  on site_documents (site_name, created_at desc);

-- Default checkpoint template per task type. When an admin picks a Task Type
-- while creating/editing a recurring task, these labels are pre-filled into
-- the checkpoints list (still editable per-task). Saving a recurring task
-- with a task_type_id upserts this template with whatever checkpoints were
-- used, so the template always reflects the most recently used set.
create table if not exists task_type_checkpoint_templates (
  id uuid primary key default gen_random_uuid(),
  task_type_id uuid not null references task_types(id) on delete cascade,
  label text not null,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_tt_checkpoint_templates_type
  on task_type_checkpoint_templates(task_type_id);

-- ============ TASKS ============
create table if not exists tasks (
  id uuid primary key default gen_random_uuid(),
  department_id uuid references departments(id),
  project_id uuid references projects(id),
  task_type_id uuid references task_types(id),
  assigned_to uuid not null references users(id) on delete cascade,
  assigned_by uuid not null references users(id),
  description text not null,
  hours_to_complete numeric,
  target_date timestamptz not null,
  priority text not null default 'Medium' check (priority in ('Low', 'Medium', 'High')),
  rescheduling_possible boolean not null default false,
  updation_allowed boolean not null default true,
  attachment_url text,
  voice_note_url text,
  status text not null default 'Pending' check (status in ('Pending', 'In Progress', 'Completed', 'Rejected')),
  status_note text,
  accepted_at timestamptz,
  rejected_at timestamptz,
  verifier_id uuid references users(id),
  verification_status text check (verification_status in ('Pending Verification', 'Verified', 'Verification Rejected')),
  verification_note text,
  verification_attachment_urls text[],
  correction_voice_url text,
  created_at timestamptz not null default now()
);

-- Postgres auto-names these constraints "tasks_assigned_to_fkey",
-- "tasks_assigned_by_fkey" and "tasks_verifier_id_fkey" — the backend's
-- nested-select query (routes/tasks.js → TASK_SELECT) relies on exactly
-- those names, so don't rename them.

create index if not exists idx_tasks_assigned_to on tasks(assigned_to);
create index if not exists idx_tasks_status on tasks(status);
create index if not exists idx_tasks_verification_status on tasks(verification_status);

-- ============ RECURRING TASKS ============
-- A recurring task is a template (e.g. "Daily site safety check") that
-- fires on a schedule. Each fire date gets one "instance" row, and each
-- instance tracks which checkpoints have been ticked.

create table if not exists recurring_tasks (
  id uuid primary key default gen_random_uuid(),
  department_id uuid references departments(id),
  project_id uuid references projects(id),
  task_type_id uuid references task_types(id),
  assigned_to uuid not null references users(id) on delete cascade,
  assigned_by uuid not null references users(id),
  description text not null,
  priority text not null default 'Medium' check (priority in ('Low', 'Medium', 'High')),
  frequency text not null check (frequency in (
    'Daily',
    'Weekly',
    'Monthly',
    'Yearly',
    'Within 1.5 month of project start',
    'After every N months'
  )),
  frequency_days text, -- Weekly: weekdays/interval; Monthly: day range; After every N months: N
  completion_duration_minutes integer check (completion_duration_minutes is null or completion_duration_minutes > 0),
  start_date date not null,
  end_date date,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Postgres auto-names these "recurring_tasks_assigned_to_fkey" and
-- "recurring_tasks_assigned_by_fkey" — routes/recurring_tasks.js (RT_SELECT)
-- relies on exactly those names, so don't rename them.

create index if not exists idx_recurring_tasks_assigned_to on recurring_tasks(assigned_to);
create index if not exists idx_recurring_tasks_active on recurring_tasks(is_active);

alter table project_deliverable_assignments
  add column if not exists recurring_task_id uuid references recurring_tasks(id) on delete set null;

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
  from projects p
  where p.id = p_project_id;

  update recurring_tasks task
  set is_active = false
  from project_deliverable_assignments current_assignment
  where current_assignment.project_id = p_project_id
    and current_assignment.recurring_task_id = task.id
    and not exists (
      select 1
      from jsonb_to_recordset(p_assignments) as selected(deliverable_id uuid, user_id uuid)
      where selected.deliverable_id = current_assignment.deliverable_id
        and selected.user_id = current_assignment.user_id
    );

  delete from project_deliverable_assignments current_assignment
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
        'After every N months',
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
    if assignment.frequency = 'After every N months' then
      if coalesce(assignment.frequency_days, '') !~ '^[1-9][0-9]{0,2}$' then
        raise exception 'After every N months needs a whole-number interval from 1 to 120';
      end if;
      if assignment.frequency_days::integer > 120 then
        raise exception 'After every N months needs a whole-number interval from 1 to 120';
      end if;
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
    from project_deliverable_assignments current_assignment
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
      insert into recurring_tasks (
        project_id, task_type_id, assigned_to, assigned_by, description,
        priority, frequency, frequency_days, start_date, end_date, is_active
      ) values (
        p_project_id, p_task_type_id, assignment.user_id, p_assigned_by,
        trim(assignment.task_description), 'Medium', assignment.frequency,
        nullif(assignment.frequency_days, ''), assignment_start_date, assignment_end_date, true
      )
      returning id into recurring_id;
    else
      update recurring_tasks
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
        insert into recurring_tasks (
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

    insert into project_deliverable_assignments (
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

revoke all on function public.save_project_deliverable_assignments(uuid, uuid, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.save_project_deliverable_assignments(uuid, uuid, uuid, jsonb)
  to service_role;

-- Checkpoints that belong to one specific recurring task (the list shown
-- in the create/edit modal and saved with that task).
create table if not exists recurring_task_checkpoints (
  id uuid primary key default gen_random_uuid(),
  recurring_task_id uuid not null references recurring_tasks(id) on delete cascade,
  label text not null,
  sort_order int not null default 0
);

create index if not exists idx_recurring_task_checkpoints_task
  on recurring_task_checkpoints(recurring_task_id);

-- One row per (recurring_task, due_date) — created on demand the first
-- time an employee opens "My recurring tasks" on a day it's due.
create table if not exists recurring_task_instances (
  id uuid primary key default gen_random_uuid(),
  recurring_task_id uuid not null references recurring_tasks(id) on delete cascade,
  due_date date not null,
  status text not null default 'Pending' check (status in ('Pending', 'Completed')),
  completed_at timestamptz,
  photo_url text,
  started_at timestamptz,
  duration_minutes integer,
  work_due_at timestamptz,
  created_at timestamptz not null default now(),
  unique (recurring_task_id, due_date)
);

create index if not exists idx_recurring_task_instances_task
  on recurring_task_instances(recurring_task_id);

-- Which checkpoints have been ticked for a given instance.
create table if not exists recurring_task_checkpoint_completions (
  id uuid primary key default gen_random_uuid(),
  instance_id uuid not null references recurring_task_instances(id) on delete cascade,
  checkpoint_id uuid not null references recurring_task_checkpoints(id) on delete cascade,
  completed_at timestamptz not null default now(),
  unique (instance_id, checkpoint_id)
);

create index if not exists idx_rt_checkpoint_completions_instance
  on recurring_task_checkpoint_completions(instance_id);

-- ============ TICKETS ============
create table if not exists tickets (
  id uuid primary key default gen_random_uuid(),
  task_id uuid references tasks(id) on delete set null,
  raised_by uuid not null references users(id),
  description text not null,
  status text not null default 'Open' check (status in ('Open', 'Resolved')),
  created_at timestamptz not null default now()
);

-- ============ STORAGE BUCKET (for attachments + voice notes) ============
-- Public bucket so the file links the frontend renders just work.
insert into storage.buckets (id, name, public)
values
  ('task-files', 'task-files', true),
  ('site-files', 'site-files', true)
on conflict (id) do nothing;

-- ============ ROW LEVEL SECURITY ============
alter table users enable row level security;
alter table departments enable row level security;
alter table projects enable row level security;
alter table task_types enable row level security;
alter table site_folder_types enable row level security;
alter table site_documents enable row level security;
alter table tasks enable row level security;
alter table tickets enable row level security;
alter table recurring_tasks enable row level security;
alter table recurring_task_checkpoints enable row level security;
alter table recurring_task_instances enable row level security;
alter table recurring_task_checkpoint_completions enable row level security;
alter table task_type_checkpoint_templates enable row level security;

-- These tables are only ever touched through the Express backend (which
-- already enforces requireAuth/requireAdmin in code), so RLS here just
-- needs to allow that access through rather than re-implement per-row
-- rules. If your supabaseClient.js uses the service_role key, these
-- policies are redundant (service_role bypasses RLS) but harmless.
drop policy if exists "backend full access" on recurring_tasks;
create policy "backend full access" on recurring_tasks for all using (true) with check (true);

drop policy if exists "backend full access" on recurring_task_checkpoints;
create policy "backend full access" on recurring_task_checkpoints for all using (true) with check (true);

drop policy if exists "backend full access" on recurring_task_instances;
create policy "backend full access" on recurring_task_instances for all using (true) with check (true);

drop policy if exists "backend full access" on recurring_task_checkpoint_completions;
create policy "backend full access" on recurring_task_checkpoint_completions for all using (true) with check (true);

drop policy if exists "backend full access" on task_type_checkpoint_templates;
create policy "backend full access" on task_type_checkpoint_templates for all using (true) with check (true);

drop policy if exists "backend full access" on site_folder_types;
create policy "backend full access" on site_folder_types for all using (true) with check (true);

drop policy if exists "backend full access" on site_documents;
create policy "backend full access" on site_documents for all using (true) with check (true);

grant select, insert, update, delete on site_folder_types, site_documents to anon, authenticated;


-- =====================================================================
-- MIGRATION (run these on existing databases that already have tasks table)
-- In Supabase → SQL Editor → New query → paste and run one at a time
-- =====================================================================

-- ALTER TABLE tasks ADD COLUMN IF NOT EXISTS accepted_at timestamptz;
-- ALTER TABLE tasks ADD COLUMN IF NOT EXISTS rejected_at timestamptz;
-- ALTER TABLE tasks ADD COLUMN IF NOT EXISTS verification_attachment_urls text[];
-- ALTER TABLE tasks ADD COLUMN IF NOT EXISTS correction_voice_url text;

-- If you already had recurring tasks working before and only need to add
-- the checkpoint-template table, run just this part:
--
-- create table if not exists task_type_checkpoint_templates (
--   id uuid primary key default gen_random_uuid(),
--   task_type_id uuid not null references task_types(id) on delete cascade,
--   label text not null,
--   sort_order int not null default 0,
--   created_at timestamptz not null default now()
-- );
-- create index if not exists idx_tt_checkpoint_templates_type
--   on task_type_checkpoint_templates(task_type_id);
-- alter table task_type_checkpoint_templates enable row level security;
