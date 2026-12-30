-- ============================================================
-- PIWS Recruitment System - Supabase V1
-- Nationwide-ready application form
--
-- Run this script in the Supabase SQL Editor BEFORE connecting
-- the public Join Us form.
-- ============================================================

create extension if not exists pgcrypto;


-- ============================================================
-- 1. RECRUITMENT APPLICATIONS
-- ============================================================

create table if not exists public.recruitment_applications (
  id uuid primary key default gen_random_uuid(),

  role_slug text not null
    default 'business-development-client-acquisition-executive',

  -- Personal information
  full_name text not null,
  email text not null,
  phone_whatsapp text not null,
  city text not null,
  state text not null,

  -- Education
  highest_qualification text not null,
  institution text,
  course_of_study text,
  graduation_year integer
    check (
      graduation_year is null
      or graduation_year between 1980 and 2035
    ),

  -- Experience and fit
  experience_summary text,
  previous_employer text,
  why_piws text not null,
  approach_answer text not null,

  -- Location / representation questions
  based_in_benin_city boolean not null,
  represent_current_state boolean not null,
  local_client_meetings boolean not null,

  availability text not null,

  -- CV
  cv_path text not null,
  cv_original_name text,

  -- Consent and admin workflow
  privacy_consent boolean not null default false,

  status text not null default 'new'
    check (
      status in (
        'new',
        'reviewing',
        'shortlisted',
        'interview',
        'offer',
        'hired',
        'rejected',
        'withdrawn'
      )
    ),

  admin_notes text,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);


-- Helpful dashboard indexes
create index if not exists
  recruitment_applications_status_idx
  on public.recruitment_applications(status);

create index if not exists
  recruitment_applications_created_at_idx
  on public.recruitment_applications(created_at desc);

create index if not exists
  recruitment_applications_state_idx
  on public.recruitment_applications(state);

create index if not exists
  recruitment_applications_benin_idx
  on public.recruitment_applications(based_in_benin_city);


-- ============================================================
-- 2. PIWS ADMIN AUTHORIZATION
-- ============================================================

-- Future admin authorization table.
-- Authorized PIWS administrators are added after Supabase Auth
-- login accounts are created.

create table if not exists public.piws_admins (
  user_id uuid primary key
    references auth.users(id)
    on delete cascade,

  display_name text,

  created_at timestamptz not null default now()
);


-- ============================================================
-- 3. UPDATED_AT TRIGGER
-- ============================================================

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;


drop trigger if exists
  recruitment_applications_set_updated_at
  on public.recruitment_applications;


create trigger
  recruitment_applications_set_updated_at
before update
on public.recruitment_applications
for each row
execute function public.set_updated_at();


-- ============================================================
-- 4. ROW LEVEL SECURITY
-- ============================================================

alter table public.recruitment_applications
  enable row level security;

alter table public.piws_admins
  enable row level security;


-- Public applicants may INSERT only into applicant-controlled
-- columns. They cannot set status, admin notes, or timestamps.

revoke insert
on public.recruitment_applications
from anon, authenticated;


grant insert (
  id,
  role_slug,
  full_name,
  email,
  phone_whatsapp,
  city,
  state,
  highest_qualification,
  institution,
  course_of_study,
  graduation_year,
  experience_summary,
  previous_employer,
  why_piws,
  approach_answer,
  based_in_benin_city,
  represent_current_state,
  local_client_meetings,
  availability,
  cv_path,
  cv_original_name,
  privacy_consent
)
on public.recruitment_applications
to anon, authenticated;


-- Remove policies first so the script can safely be rerun.
drop policy if exists
  "Public can submit recruitment applications"
  on public.recruitment_applications;

drop policy if exists
  "PIWS admins can read recruitment applications"
  on public.recruitment_applications;

drop policy if exists
  "PIWS admins can update recruitment applications"
  on public.recruitment_applications;

drop policy if exists
  "PIWS admins can delete recruitment applications"
  on public.recruitment_applications;

drop policy if exists
  "Admins can view their own admin record"
  on public.piws_admins;


-- Public application submission policy
create policy
  "Public can submit recruitment applications"
on public.recruitment_applications
for insert
to anon, authenticated
with check (
  privacy_consent = true

  and status = 'new'

  and length(full_name)
    between 2 and 120

  and length(email)
    between 5 and 160

  and length(phone_whatsapp)
    between 5 and 40

  and length(city)
    between 2 and 100

  and length(state)
    between 2 and 100
);


-- Authorized PIWS administrators can read applications.
create policy
  "PIWS admins can read recruitment applications"
on public.recruitment_applications
for select
to authenticated
using (
  exists (
    select 1
    from public.piws_admins a
    where a.user_id = auth.uid()
  )
);


-- Authorized PIWS administrators can update applications.
create policy
  "PIWS admins can update recruitment applications"
on public.recruitment_applications
for update
to authenticated
using (
  exists (
    select 1
    from public.piws_admins a
    where a.user_id = auth.uid()
  )
)
with check (
  exists (
    select 1
    from public.piws_admins a
    where a.user_id = auth.uid()
  )
);


-- Authorized PIWS administrators can delete applications.
create policy
  "PIWS admins can delete recruitment applications"
on public.recruitment_applications
for delete
to authenticated
using (
  exists (
    select 1
    from public.piws_admins a
    where a.user_id = auth.uid()
  )
);


-- Administrators may verify their own admin authorization row.
create policy
  "Admins can view their own admin record"
on public.piws_admins
for select
to authenticated
using (
  user_id = auth.uid()
);


-- ============================================================
-- 5. PRIVATE CV STORAGE BUCKET
-- ============================================================

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'applicant-cvs',
  'applicant-cvs',
  false,
  5242880,
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]
)
on conflict (id)
do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;


-- ============================================================
-- 6. STORAGE SECURITY POLICIES
-- ============================================================

drop policy if exists
  "Public can upload applicant CVs"
  on storage.objects;

drop policy if exists
  "PIWS admins can read applicant CVs"
  on storage.objects;

drop policy if exists
  "PIWS admins can delete applicant CVs"
  on storage.objects;


-- Public visitors can upload into the applications folder only.
create policy
  "Public can upload applicant CVs"
on storage.objects
for insert
to anon, authenticated
with check (
  bucket_id = 'applicant-cvs'
  and (storage.foldername(name))[1] = 'applications'
);


-- Only authorized PIWS administrators can read CV files.
create policy
  "PIWS admins can read applicant CVs"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'applicant-cvs'

  and exists (
    select 1
    from public.piws_admins a
    where a.user_id = auth.uid()
  )
);


-- Only authorized PIWS administrators can delete CV files.
create policy
  "PIWS admins can delete applicant CVs"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'applicant-cvs'

  and exists (
    select 1
    from public.piws_admins a
    where a.user_id = auth.uid()
  )
);


-- ============================================================
-- 7. ADD YOUR ADMIN ACCOUNT LATER
-- ============================================================
--
-- After we create your Supabase Auth admin login, replace
-- YOUR_AUTH_USER_UUID with your actual Supabase Auth user UUID:
--
-- insert into public.piws_admins (user_id, display_name)
-- values ('YOUR_AUTH_USER_UUID', 'Paul Ikeifun');
--
-- ============================================================
