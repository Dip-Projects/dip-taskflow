-- Folder types and site documents used by the MDO upload form and client portal.
-- Safe to run more than once.

create table if not exists public.site_folder_types (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create unique index if not exists site_folder_types_name_lower_key
  on public.site_folder_types (lower(name));

insert into public.site_folder_types (name)
values
  ('Drawing'),
  ('Worksheet'),
  ('MOM'),
  ('Register'),
  ('Tendering'),
  ('Comparison'),
  ('Workorder'),
  ('Estimate')
on conflict do nothing;

create table if not exists public.site_documents (
  id uuid primary key default gen_random_uuid(),
  site_name text not null,
  folder_type_id uuid not null references public.site_folder_types(id),
  folder_type text not null,
  document_date date not null default current_date,
  info text not null default '',
  file_urls jsonb not null default '[]'::jsonb,
  uploaded_by text,
  created_at timestamptz not null default now()
);

alter table public.site_documents
  add column if not exists document_date date;

update public.site_documents
set document_date = created_at::date
where document_date is null;

alter table public.site_documents
  alter column document_date set default current_date,
  alter column document_date set not null;

create index if not exists site_documents_site_created_idx
  on public.site_documents (site_name, created_at desc);
create index if not exists site_documents_site_document_date_idx
  on public.site_documents (site_name, document_date desc);

alter table public.site_folder_types enable row level security;
drop policy if exists site_open_site_folder_types on public.site_folder_types;
create policy site_open_site_folder_types on public.site_folder_types
  for all to anon, authenticated using (true) with check (true);
grant select, insert, update, delete on public.site_folder_types to anon, authenticated;

alter table public.site_documents enable row level security;
drop policy if exists site_open_site_documents on public.site_documents;
create policy site_open_site_documents on public.site_documents
  for all to anon, authenticated using (true) with check (true);
grant select, insert, update, delete on public.site_documents to anon, authenticated;

notify pgrst, 'reload schema';
