create extension if not exists pgcrypto;

create table if not exists public.hospitals (
  id text primary key,
  name text not null,
  created_at timestamptz not null default now()
);

alter table public.hospitals enable row level security;

insert into public.hospitals (id, name)
values ('hospital-px-flow', 'Hospital Px Flow')
on conflict (id) do nothing;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  department text not null check (department in ('admitting','er','ward','isolation','opd','animalbite','csr','lab','pharmacy','billing','medrec','flow')),
  hospital_id text references public.hospitals(id),
  is_developer boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
drop policy if exists "profiles read own" on public.profiles;
create policy "profiles read own" on public.profiles
  for select to authenticated using (id = auth.uid());

drop policy if exists "hospital read own" on public.hospitals;
create policy "hospital read own" on public.hospitals
  for select to authenticated
  using (id = (select hospital_id from public.profiles where id = auth.uid()));

grant usage on schema public to authenticated;
grant select on public.profiles to authenticated;
grant select on public.hospitals to authenticated;

create table if not exists public.workspaces (
  id text primary key,
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.workspaces enable row level security;
drop policy if exists "workspace read" on public.workspaces;
create policy "workspace read" on public.workspaces
  for select to authenticated
  using (id = (select hospital_id from public.profiles where id = auth.uid()));
drop policy if exists "workspace insert" on public.workspaces;
create policy "workspace insert" on public.workspaces
  for insert to authenticated
  with check (id = (select hospital_id from public.profiles where id = auth.uid()));
drop policy if exists "workspace update" on public.workspaces;
create policy "workspace update" on public.workspaces
  for update to authenticated
  using (id = (select hospital_id from public.profiles where id = auth.uid()))
  with check (id = (select hospital_id from public.profiles where id = auth.uid()));

grant select, insert, update on public.workspaces to authenticated;

insert into public.workspaces (id, state)
values (
  'hospital-px-flow',
  '{"version":2,"seq":{"patient":1000,"request":2000,"activity":3000,"notification":4000,"trash":5000,"mrn":1001},"patients":[],"requests":[],"activity":[],"notifications":[],"trash":[]}'::jsonb
)
on conflict (id) do nothing;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  new_hospital_id text;
  requested_hospital text;
  provided_hospital_id text;
begin
  requested_hospital := nullif(trim(new.raw_user_meta_data ->> 'hospital_name'), '');
  provided_hospital_id := nullif(trim(new.raw_user_meta_data ->> 'hospital_id'), '');
  if provided_hospital_id is not null then
    insert into public.profiles (id, email, department, hospital_id)
      values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'department', 'opd'), provided_hospital_id)
      on conflict (id) do update
        set email = excluded.email,
            department = excluded.department,
            hospital_id = excluded.hospital_id;
  elsif requested_hospital is not null then
    new_hospital_id := 'hosp_' || replace(gen_random_uuid()::text, '-', '');
    insert into public.hospitals (id, name)
      values (new_hospital_id, requested_hospital);
    insert into public.workspaces (id, state)
      values (
        new_hospital_id,
        '{"version":2,"seq":{"patient":1000,"request":2000,"activity":3000,"notification":4000,"trash":5000,"mrn":1001},"patients":[],"requests":[],"activity":[],"notifications":[],"trash":[]}'::jsonb
      )
      on conflict (id) do nothing;
    insert into public.profiles (id, email, department, hospital_id)
      values (new.id, new.email, 'flow', new_hospital_id)
      on conflict (id) do update
        set email = excluded.email,
            department = 'flow',
            hospital_id = new_hospital_id;
  else
    insert into public.profiles (id, email, department)
      values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'department', 'opd'))
      on conflict (id) do update
        set email = excluded.email,
            department = excluded.department;
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

do $$ begin
  alter publication supabase_realtime add table public.workspaces;
exception when duplicate_object then null;
end $$;
