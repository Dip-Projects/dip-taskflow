-- Store an optional public image URL for each office holiday.
alter table public.office_holidays
  add column if not exists image_url text;

-- Calendar images are independent of holidays and can be assigned to any date range.
create table if not exists public.office_calendar_images (
  id uuid primary key default gen_random_uuid(),
  from_date date not null,
  to_date date not null,
  image_url text not null,
  created_at timestamptz not null default now(),
  constraint office_calendar_images_to_after_from check (to_date >= from_date)
);

create index if not exists idx_office_calendar_images_dates
  on public.office_calendar_images(from_date, to_date);

alter table public.office_calendar_images enable row level security;

notify pgrst, 'reload schema';
