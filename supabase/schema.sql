create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  department text not null check (department in ('admitting','er','ward','opd','csr','lab','pharmacy','billing','medrec','flow')),
  is_developer boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
drop policy if exists "profiles read own" on public.profiles;
create policy "profiles read own" on public.profiles
  for select to authenticated using (id = auth.uid());

grant usage on schema public to authenticated;
grant select on public.profiles to authenticated;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, department)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'department', 'opd')
  )
  on conflict (id) do update
    set email = excluded.email,
        department = excluded.department;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

create table if not exists public.workspaces (
  id text primary key,
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.workspaces enable row level security;
drop policy if exists "workspace read" on public.workspaces;
create policy "workspace read" on public.workspaces
  for select to authenticated using (true);
drop policy if exists "workspace insert" on public.workspaces;
create policy "workspace insert" on public.workspaces
  for insert to authenticated with check (true);
drop policy if exists "workspace update" on public.workspaces;
create policy "workspace update" on public.workspaces
  for update to authenticated using (true) with check (true);

grant select, insert, update on public.workspaces to authenticated;

insert into public.workspaces (id, state)
values (
  'hospital-px-flow',
  '{"version":2,"seq":{"patient":1000,"request":2000,"activity":3000,"notification":4000,"trash":5000,"mrn":1001},"patients":[],"requests":[],"activity":[],"notifications":[],"trash":[]}'::jsonb
)
on conflict (id) do nothing;

do $$ begin
  alter publication supabase_realtime add table public.workspaces;
exception when duplicate_object then null;
end $$;
