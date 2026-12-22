alter table public.users
  add column if not exists can_upload_files boolean not null default false,
  add column if not exists can_view_all_files boolean not null default false,
  add column if not exists can_access_monthly_report boolean not null default false;

notify pgrst, 'reload schema';
