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
  department text not null check (department in ('opd','er','admitting','ward','isolation','animalbite','csr','pharmacy','lab','billing','medrec','flow')),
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

-- Legacy shared JSON workspace. Kept only as an inaccessible migration backup.
create table if not exists public.workspaces (
  id text primary key,
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.workspaces enable row level security;
drop policy if exists "workspace read" on public.workspaces;
drop policy if exists "workspace insert" on public.workspaces;
drop policy if exists "workspace update" on public.workspaces;
revoke all on public.workspaces from anon, authenticated;

create table if not exists public.workspace_meta (
  hospital_id text primary key references public.hospitals(id) on delete cascade,
  version integer not null default 2,
  seq jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.patients (
  hospital_id text not null references public.hospitals(id) on delete cascade,
  id text not null,
  mrn text,
  name text,
  stage text,
  priority text,
  updated_at timestamptz,
  data jsonb not null,
  position integer not null default 0,
  created_by uuid,
  updated_by uuid,
  created_at timestamptz not null default now(),
  primary key (hospital_id, id)
);
create index if not exists patients_hospital_stage_idx on public.patients (hospital_id, stage);

create table if not exists public.requests (
  hospital_id text not null references public.hospitals(id) on delete cascade,
  id text not null,
  patient_id text,
  from_department text,
  to_department text,
  status text,
  priority text,
  type text,
  data jsonb not null,
  position integer not null default 0,
  created_by uuid,
  updated_by uuid,
  created_at timestamptz,
  updated_at timestamptz,
  primary key (hospital_id, id)
);
create index if not exists requests_hospital_patient_idx on public.requests (hospital_id, patient_id);
create index if not exists requests_hospital_departments_idx on public.requests (hospital_id, from_department, to_department);

create table if not exists public.activity_log (
  hospital_id text not null references public.hospitals(id) on delete cascade,
  id text not null,
  patient_id text,
  department text,
  text text,
  at timestamptz,
  data jsonb not null,
  position integer not null default 0,
  primary key (hospital_id, id)
);
create index if not exists activity_hospital_patient_idx on public.activity_log (hospital_id, patient_id);

create table if not exists public.notifications (
  hospital_id text not null references public.hospitals(id) on delete cascade,
  id text not null,
  patient_id text,
  request_id text,
  to_department text,
  kind text,
  text text,
  at timestamptz,
  read boolean not null default false,
  data jsonb not null,
  position integer not null default 0,
  primary key (hospital_id, id)
);
create index if not exists notifications_hospital_department_idx on public.notifications (hospital_id, to_department);

create table if not exists public.trash (
  hospital_id text not null references public.hospitals(id) on delete cascade,
  id text not null,
  patient_id text,
  deleted_at timestamptz,
  deleted_by text,
  data jsonb not null,
  position integer not null default 0,
  primary key (hospital_id, id)
);

create table if not exists public.audit_log (
  id bigserial primary key,
  hospital_id text not null references public.hospitals(id) on delete cascade,
  actor_id uuid,
  actor_email text,
  actor_department text,
  effective_role text,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_log_hospital_created_idx on public.audit_log (hospital_id, created_at desc);

create table if not exists public.workspace_revisions (
  hospital_id text primary key references public.hospitals(id) on delete cascade,
  revision bigint not null default 1,
  updated_at timestamptz not null default now()
);
alter table public.workspace_revisions enable row level security;
drop policy if exists "workspace_revisions read own" on public.workspace_revisions;
create policy "workspace_revisions read own" on public.workspace_revisions
  for select to authenticated
  using (hospital_id = (select hospital_id from public.profiles where id = auth.uid()));
grant select on public.workspace_revisions to authenticated;

do $$
declare
  t text;
begin
  foreach t in array array['workspace_meta','patients','requests','activity_log','notifications','trash','audit_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

create or replace function public.is_department_key(p_key text)
returns boolean
language sql immutable
as $$
  select coalesce(p_key, '') in ('opd','er','admitting','ward','isolation','animalbite','csr','pharmacy','lab','billing','medrec');
$$;

create or replace function public.empty_workspace_state()
returns jsonb
language sql immutable
as $$
  select '{"version":2,"seq":{"patient":1000,"request":2000,"activity":3000,"notification":4000,"trash":5000,"mrn":1001},"patients":[],"requests":[],"activity":[],"notifications":[],"trash":[]}'::jsonb;
$$;

create or replace function public.is_patient_name_valid(p_name text)
returns boolean
language sql immutable
as $$
  select coalesce(p_name, '') ~ '^\s*[^,]+\s*,\s*[^,]+\s*$';
$$;

create or replace function public.role_patient_visible(p_patient jsonb, p_requests jsonb, p_role text)
returns boolean
language sql immutable
as $$
  select coalesce(p_patient->>'stage' = p_role, false)
    or exists (
      select 1
      from jsonb_array_elements(coalesce(p_requests, '[]'::jsonb)) r
      where r->>'patientId' = p_patient->>'id'
        and r->>'status' in ('new', 'accepted')
        and (r->>'from' = p_role or r->>'to' = p_role)
    );
$$;

create or replace function public.role_trash_visible(p_trash jsonb, p_role text)
returns boolean
language sql immutable
as $$
  select coalesce(p_trash->'patient'->>'stage' = p_role, false)
    or coalesce(p_trash->>'deletedBy' = p_role, false);
$$;

create or replace function public.load_full_workspace_state(p_hospital_id text)
returns jsonb
language plpgsql
security definer set search_path = public, pg_temp
as $$
declare
  v_default jsonb := public.empty_workspace_state();
  v_meta public.workspace_meta;
begin
  select * into v_meta from public.workspace_meta where hospital_id = p_hospital_id;
  if v_meta.hospital_id is null then
    return v_default;
  end if;
  return jsonb_build_object(
    'version', coalesce(v_meta.version, 2),
    'seq', coalesce(v_meta.seq, v_default->'seq'),
    'patients', coalesce((
      select jsonb_agg(data order by position)
      from public.patients
      where hospital_id = p_hospital_id
    ), '[]'::jsonb),
    'requests', coalesce((
      select jsonb_agg(data order by position)
      from public.requests
      where hospital_id = p_hospital_id
    ), '[]'::jsonb),
    'activity', coalesce((
      select jsonb_agg(data order by position)
      from public.activity_log
      where hospital_id = p_hospital_id
    ), '[]'::jsonb),
    'notifications', coalesce((
      select jsonb_agg(data order by position)
      from public.notifications
      where hospital_id = p_hospital_id
    ), '[]'::jsonb),
    'trash', coalesce((
      select jsonb_agg(data order by position)
      from public.trash
      where hospital_id = p_hospital_id
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.load_full_workspace_state(text) from public, anon, authenticated;

create or replace function public.persist_workspace_state(
  p_hospital text,
  p_state jsonb,
  p_actor uuid,
  p_actor_email text,
  p_actor_department text,
  p_role text,
  p_action text,
  p_details jsonb
)
returns void
language plpgsql
security definer set search_path = public, pg_temp
as $$
begin
  insert into public.workspace_meta (hospital_id, version, seq, updated_at)
  values (
    p_hospital,
    coalesce((p_state->>'version')::integer, 2),
    coalesce(p_state->'seq', public.empty_workspace_state()->'seq'),
    now()
  )
  on conflict (hospital_id) do update
    set version = excluded.version,
        seq = excluded.seq,
        updated_at = now();

  delete from public.patients where hospital_id = p_hospital;
  insert into public.patients (hospital_id, id, mrn, name, stage, priority, updated_at, data, position, created_by, updated_by)
  select
    p_hospital,
    p->>'id',
    p->>'mrn',
    p->>'name',
    p->>'stage',
    p->>'priority',
    nullif(p->>'updatedAt', '')::timestamptz,
    p,
    ord::integer,
    p_actor,
    p_actor
  from jsonb_array_elements(coalesce(p_state->'patients', '[]'::jsonb)) with ordinality as t(p, ord)
  where p->>'id' is not null;

  delete from public.requests where hospital_id = p_hospital;
  insert into public.requests (hospital_id, id, patient_id, from_department, to_department, status, priority, type, data, position, created_by, updated_by, created_at, updated_at)
  select
    p_hospital,
    r->>'id',
    r->>'patientId',
    r->>'from',
    r->>'to',
    r->>'status',
    r->>'priority',
    r->>'type',
    r,
    ord::integer,
    p_actor,
    p_actor,
    nullif(r->>'createdAt', '')::timestamptz,
    nullif(r->>'updatedAt', '')::timestamptz
  from jsonb_array_elements(coalesce(p_state->'requests', '[]'::jsonb)) with ordinality as t(r, ord)
  where r->>'id' is not null;

  delete from public.activity_log where hospital_id = p_hospital;
  insert into public.activity_log (hospital_id, id, patient_id, department, text, at, data, position)
  select
    p_hospital,
    a->>'id',
    a->>'patientId',
    a->>'dept',
    a->>'text',
    nullif(a->>'at', '')::timestamptz,
    a,
    ord::integer
  from jsonb_array_elements(coalesce(p_state->'activity', '[]'::jsonb)) with ordinality as t(a, ord)
  where a->>'id' is not null;

  delete from public.notifications where hospital_id = p_hospital;
  insert into public.notifications (hospital_id, id, patient_id, request_id, to_department, kind, text, at, read, data, position)
  select
    p_hospital,
    n->>'id',
    n->>'patientId',
    n->>'requestId',
    n->>'to',
    n->>'kind',
    n->>'text',
    nullif(n->>'at', '')::timestamptz,
    coalesce((n->>'read')::boolean, false),
    n,
    ord::integer
  from jsonb_array_elements(coalesce(p_state->'notifications', '[]'::jsonb)) with ordinality as t(n, ord)
  where n->>'id' is not null;

  delete from public.trash where hospital_id = p_hospital;
  insert into public.trash (hospital_id, id, patient_id, deleted_at, deleted_by, data, position)
  select
    p_hospital,
    t->>'id',
    t->'patient'->>'id',
    nullif(t->>'deletedAt', '')::timestamptz,
    t->>'deletedBy',
    t,
    ord::integer
  from jsonb_array_elements(coalesce(p_state->'trash', '[]'::jsonb)) with ordinality as t(t, ord)
  where t->>'id' is not null;

  insert into public.workspace_revisions (hospital_id, revision, updated_at)
  values (p_hospital, 1, now())
  on conflict (hospital_id) do update
    set revision = public.workspace_revisions.revision + 1,
        updated_at = now();

  insert into public.audit_log (hospital_id, actor_id, actor_email, actor_department, effective_role, action, details)
  values (p_hospital, p_actor, p_actor_email, p_actor_department, p_role, coalesce(p_action, 'save'), coalesce(p_details, '{}'::jsonb));
end;
$$;
revoke all on function public.persist_workspace_state(text, jsonb, uuid, text, text, text, text, jsonb) from public, anon, authenticated;

create or replace function public.compute_census_summary(p_state jsonb)
returns jsonb
language sql stable
as $$
  select jsonb_build_object(
    'inpatients', (
      select count(*) from jsonb_array_elements(coalesce(p_state->'patients', '[]'::jsonb)) p
      where nullif(p->'census'->>'admittedAt', '') is not null
        and coalesce(p->>'stage', '') not in ('discharged', 'transferred')
    ),
    'opdAt', (
      select count(*) from jsonb_array_elements(coalesce(p_state->'patients', '[]'::jsonb)) p
      where nullif(p->'census'->>'opdAt', '') is not null
        and (nullif(p->'census'->>'opdAt', '')::timestamptz)::date = current_date
    ),
    'deliveryAt', (
      select count(*) from jsonb_array_elements(coalesce(p_state->'patients', '[]'::jsonb)) p
      where nullif(p->'census'->>'deliveryAt', '') is not null
        and (nullif(p->'census'->>'deliveryAt', '')::timestamptz)::date = current_date
    ),
    'admissionAt', (
      select count(*) from jsonb_array_elements(coalesce(p_state->'patients', '[]'::jsonb)) p
      where p->'admitting'->>'status' = 'Admitted'
        and nullif(p->'census'->>'admissionAt', '') is not null
        and (nullif(p->'census'->>'admissionAt', '')::timestamptz)::date = current_date
    ),
    'admittedAt', (
      select count(*) from jsonb_array_elements(coalesce(p_state->'patients', '[]'::jsonb)) p
      where nullif(p->'census'->>'admittedAt', '') is not null
        and (nullif(p->'census'->>'admittedAt', '')::timestamptz)::date = current_date
    ),
    'erAt', (
      select count(*) from jsonb_array_elements(coalesce(p_state->'patients', '[]'::jsonb)) p
      where nullif(p->'census'->>'erAt', '') is not null
        and (nullif(p->'census'->>'erAt', '')::timestamptz)::date = current_date
    ),
    'labAt', (
      select count(*) from jsonb_array_elements(coalesce(p_state->'patients', '[]'::jsonb)) p
      where nullif(p->'census'->>'labAt', '') is not null
        and (nullif(p->'census'->>'labAt', '')::timestamptz)::date = current_date
    ),
    'dischargedAt', (
      select count(*) from jsonb_array_elements(coalesce(p_state->'patients', '[]'::jsonb)) p
      where nullif(p->'census'->>'dischargedAt', '') is not null
        and (nullif(p->'census'->>'dischargedAt', '')::timestamptz)::date = current_date
    ),
    'animalBiteClinicAt', (
      select count(*) from jsonb_array_elements(coalesce(p_state->'patients', '[]'::jsonb)) p
      where nullif(p->'census'->>'animalBiteClinicAt', '') is not null
        and (nullif(p->'census'->>'animalBiteClinicAt', '')::timestamptz)::date = current_date
    ),
    'surgeryAt', (
      select count(*) from jsonb_array_elements(coalesce(p_state->'patients', '[]'::jsonb)) p
      where nullif(p->'census'->>'surgeryAt', '') is not null
        and (nullif(p->'census'->>'surgeryAt', '')::timestamptz)::date = current_date
    )
  );
$$;
revoke all on function public.compute_census_summary(jsonb) from public, anon, authenticated;

create or replace function public.get_workspace_state(p_role text default null)
returns jsonb
language plpgsql
security definer set search_path = public, pg_temp
as $$
declare
  v_profile public.profiles;
  v_full jsonb;
  v_summary jsonb;
  v_dept text;
  v_visible_ids jsonb;
begin
  select * into v_profile from public.profiles where id = auth.uid();
  if v_profile.id is null or v_profile.hospital_id is null then
    raise exception 'This account is not linked to a hospital department.';
  end if;

  v_full := public.load_full_workspace_state(v_profile.hospital_id);
  v_summary := public.compute_census_summary(v_full);

  if v_profile.is_developer or v_profile.department = 'flow' then
    return jsonb_set(v_full, '{censusSummary}', v_summary, true);
  end if;

  v_dept := v_profile.department;
  v_visible_ids := coalesce((
    select jsonb_agg(p->>'id')
    from jsonb_array_elements(v_full->'patients') p
    where public.role_patient_visible(p, v_full->'requests', v_dept)
  ), '[]'::jsonb);

  return jsonb_build_object(
    'version', v_full->'version',
    'seq', v_full->'seq',
    'patients', coalesce((
      select jsonb_agg(p order by ord)
      from jsonb_array_elements(v_full->'patients') with ordinality as t(p, ord)
      where p->>'id' in (select jsonb_array_elements_text(v_visible_ids))
    ), '[]'::jsonb),
    'requests', coalesce((
      select jsonb_agg(r order by ord)
      from jsonb_array_elements(v_full->'requests') with ordinality as t(r, ord)
      where r->>'from' = v_dept or r->>'to' = v_dept
    ), '[]'::jsonb),
    'activity', coalesce((
      select jsonb_agg(a order by ord)
      from jsonb_array_elements(v_full->'activity') with ordinality as t(a, ord)
      where a->>'patientId' in (select jsonb_array_elements_text(v_visible_ids))
    ), '[]'::jsonb),
    'notifications', coalesce((
      select jsonb_agg(n order by ord)
      from jsonb_array_elements(v_full->'notifications') with ordinality as t(n, ord)
      where n->>'to' = v_dept
    ), '[]'::jsonb),
    'trash', coalesce((
      select jsonb_agg(tr order by ord)
      from jsonb_array_elements(v_full->'trash') with ordinality as t(tr, ord)
      where public.role_trash_visible(tr, v_dept)
    ), '[]'::jsonb),
    'censusSummary', v_summary
  );
end;
$$;
revoke all on function public.get_workspace_state(text) from public, anon;
grant execute on function public.get_workspace_state(text) to authenticated;

create or replace function public.save_workspace_state(p_state jsonb, p_role text default null)
returns jsonb
language plpgsql
security definer set search_path = public, pg_temp
as $$
declare
  v_profile public.profiles;
  v_hospital text;
  v_role text;
  v_old jsonb;
  v_new jsonb;
  v_old_patients jsonb;
  v_old_requests jsonb;
  v_old_activity jsonb;
  v_old_notifications jsonb;
  v_old_trash jsonb;
  v_prop_patients jsonb;
  v_prop_requests jsonb;
  v_prop_activity jsonb;
  v_prop_notifications jsonb;
  v_prop_trash jsonb;
  v_seq jsonb;
  v_key text;
  v_item jsonb;
  v_patient jsonb;
  v_old_entry jsonb;
  v_prop_entry jsonb;
  v_merged jsonb;
  v_bundle jsonb;
  v_dept_keys text[] := array['admitting','er','ward','isolation','opd','animalbite','csr','lab','pharmacy','billing','medrec'];
  v_dept_key text;
  v_id text;
  v_pid text;
  v_new_patients jsonb := '[]'::jsonb;
  v_new_requests jsonb := '[]'::jsonb;
  v_new_activity jsonb := '[]'::jsonb;
  v_new_notifications jsonb := '[]'::jsonb;
  v_new_trash jsonb := '[]'::jsonb;
  v_proposed_patient_ids jsonb := '[]'::jsonb;
  v_new_patient_ids jsonb := '[]'::jsonb;
  v_new_request_ids jsonb := '[]'::jsonb;
  v_new_activity_ids jsonb := '[]'::jsonb;
  v_new_notification_ids jsonb := '[]'::jsonb;
  v_new_trash_ids jsonb := '[]'::jsonb;
  v_visible_trash_ids jsonb := '[]'::jsonb;
  v_prop_trash_ids jsonb := '[]'::jsonb;
  v_removed_visible_ids jsonb := '[]'::jsonb;
  v_restored_bundles jsonb := '[]'::jsonb;
  v_restored_request_ids jsonb := '[]'::jsonb;
  v_restored_activity_ids jsonb := '[]'::jsonb;
  v_restored_notification_ids jsonb := '[]'::jsonb;
  v_restored boolean;
  v_patient_changes jsonb;
  v_request_changes jsonb;
  v_activity_changes jsonb;
  v_notification_changes jsonb;
  v_trash_changes jsonb;
  v_details jsonb;
  v_prop_patient jsonb;
  v_old_patient jsonb;
  v_record record;
begin
  if p_state is null or jsonb_typeof(p_state) <> 'object' then
    raise exception 'Invalid workspace state.';
  end if;

  select * into v_profile from public.profiles where id = auth.uid();
  if v_profile.id is null or v_profile.hospital_id is null then
    raise exception 'This account is not linked to a hospital department.';
  end if;

  v_hospital := v_profile.hospital_id;
  if v_profile.is_developer then
    v_role := coalesce(nullif(trim(p_role), ''), v_profile.department);
    if not (v_role = 'flow' or public.is_department_key(v_role)) then
      v_role := v_profile.department;
    end if;
  elsif v_profile.department = 'flow' then
    v_role := 'flow';
  else
    v_role := v_profile.department;
  end if;

  v_old := public.load_full_workspace_state(v_hospital);
  v_new := v_old;

  -- Flow desk is view-only. It may only mark notifications as read.
  if v_role = 'flow' then
    v_new := jsonb_set(v_old, '{notifications}', coalesce((
      select jsonb_agg(
        case
          when coalesce((pn->>'read')::boolean, false) then jsonb_set(o, '{read}', 'true'::jsonb)
          else o
        end
        order by ord
      )
      from jsonb_array_elements(coalesce(v_old->'notifications', '[]'::jsonb)) with ordinality as t(o, ord)
      left join lateral (
        select pn
        from jsonb_array_elements(coalesce(p_state->'notifications', '[]'::jsonb)) pn
        where pn->>'id' = o->>'id'
        limit 1
      ) p on true
    ), '[]'::jsonb));

    if v_new = v_old then
      return public.get_workspace_state(p_role);
    end if;

    perform public.persist_workspace_state(
      v_hospital, v_new, v_profile.id, v_profile.email, v_profile.department, v_role,
      'notifications_read', jsonb_build_object('source', 'flow_desk')
    );
    return public.get_workspace_state(p_role);
  end if;

  v_old_patients := coalesce(v_old->'patients', '[]'::jsonb);
  v_old_requests := coalesce(v_old->'requests', '[]'::jsonb);
  v_old_activity := coalesce(v_old->'activity', '[]'::jsonb);
  v_old_notifications := coalesce(v_old->'notifications', '[]'::jsonb);
  v_old_trash := coalesce(v_old->'trash', '[]'::jsonb);
  v_prop_patients := coalesce(p_state->'patients', '[]'::jsonb);
  v_prop_requests := coalesce(p_state->'requests', '[]'::jsonb);
  v_prop_activity := coalesce(p_state->'activity', '[]'::jsonb);
  v_prop_notifications := coalesce(p_state->'notifications', '[]'::jsonb);
  v_prop_trash := coalesce(p_state->'trash', '[]'::jsonb);

  v_seq := coalesce(v_old->'seq', public.empty_workspace_state()->'seq');
  for v_key in select jsonb_object_keys(coalesce(p_state->'seq', '{}'::jsonb)) loop
    if coalesce(p_state->'seq'->>v_key, '') ~ '^[0-9]+$' then
      v_seq := jsonb_set(v_seq, array[v_key], to_jsonb(greatest(
        coalesce((v_seq->>v_key)::bigint, 0),
        (p_state->'seq'->>v_key)::bigint
      )));
    end if;
  end loop;

  v_visible_trash_ids := coalesce((
    select jsonb_agg(t->>'id')
    from jsonb_array_elements(v_old_trash) t
    where public.role_trash_visible(t, v_role)
  ), '[]'::jsonb);
  v_prop_trash_ids := coalesce((
    select jsonb_agg(t->>'id')
    from jsonb_array_elements(v_prop_trash) t
    where t->>'id' is not null
  ), '[]'::jsonb);

  -- Patients: hidden patients are preserved; visible patients can only be updated by permitted roles.
  for v_item in select value from jsonb_array_elements(v_prop_patients) loop
    if jsonb_typeof(v_item) = 'object' and v_item->>'id' is not null then
      v_id := v_item->>'id';
      select value into v_old_patient
      from jsonb_array_elements(v_old_patients)
      where value->>'id' = v_id
      limit 1;

      if v_old_patient is not null then
        if public.role_patient_visible(v_old_patient, v_old_requests, v_role) then
          v_merged := v_item;
          if coalesce(v_old_patient->>'createdAt', '') <> '' then
            v_merged := jsonb_set(v_merged, '{createdAt}', v_old_patient->'createdAt');
          end if;
          if coalesce(v_old_patient->>'stage', '') <> v_role then
            v_merged := jsonb_set(v_merged, '{stage}', v_old_patient->'stage');
            if v_old_patient ? 'stageSince' then
              v_merged := jsonb_set(v_merged, '{stageSince}', v_old_patient->'stageSince');
            else
              v_merged := v_merged - 'stageSince';
            end if;
            if v_old_patient ? 'lastTransfer' then
              v_merged := jsonb_set(v_merged, '{lastTransfer}', v_old_patient->'lastTransfer');
            else
              v_merged := v_merged - 'lastTransfer';
            end if;
          end if;
          foreach v_dept_key in array v_dept_keys loop
            if v_dept_key <> v_role then
              if v_old_patient ? v_dept_key then
                v_merged := jsonb_set(v_merged, array[v_dept_key], v_old_patient->v_dept_key);
              else
                v_merged := v_merged - v_dept_key;
              end if;
            end if;
          end loop;
          if not public.is_patient_name_valid(v_merged->>'name') then
            raise exception 'Patient name must use Last name, First name Middle name Suffix format.';
          end if;
          if not (v_proposed_patient_ids ? v_id) then
            v_new_patients := v_new_patients || jsonb_build_array(v_merged);
            v_proposed_patient_ids := v_proposed_patient_ids || jsonb_build_array(v_id);
          end if;
        end if;
      else
        v_restored := v_visible_trash_ids ? v_id;
        if v_restored or (public.is_department_key(v_item->>'stage') and v_item->>'stage' = v_role) then
          if not public.is_patient_name_valid(v_item->>'name') then
            raise exception 'Patient name must use Last name, First name Middle name Suffix format.';
          end if;
          if not (v_proposed_patient_ids ? v_id) then
            v_new_patients := v_new_patients || jsonb_build_array(v_item);
            v_proposed_patient_ids := v_proposed_patient_ids || jsonb_build_array(v_id);
          end if;
        else
          raise exception 'You can only register a patient in your own department.';
        end if;
      end if;
    end if;
  end loop;

  v_new_patient_ids := v_proposed_patient_ids;
  for v_record in
    select value as item from jsonb_array_elements(v_old_patients)
  loop
    v_item := v_record.item;
    v_id := v_item->>'id';
    if public.role_patient_visible(v_item, v_old_requests, v_role) then
      if not (v_new_patient_ids ? v_id) then
        if not ((v_item->>'stage') = v_role or v_role in ('er', 'ward')) then
          raise exception 'You do not have permission to delete this patient.';
        end if;
        v_removed_visible_ids := v_removed_visible_ids || jsonb_build_array(v_id);
      end if;
    else
      if not (v_new_patient_ids ? v_id) then
        v_new_patients := v_new_patients || jsonb_build_array(v_item);
        v_new_patient_ids := v_new_patient_ids || jsonb_build_array(v_id);
      end if;
    end if;
  end loop;

  -- Trash: hidden entries are preserved; deleting a live patient creates/updates a full bundle.
  for v_item in select value from jsonb_array_elements(v_prop_trash) loop
    if jsonb_typeof(v_item) = 'object' and v_item->>'id' is not null then
      v_id := v_item->>'id';
      select value into v_old_entry
      from jsonb_array_elements(v_old_trash)
      where value->>'id' = v_id
      limit 1;

      if v_old_entry is not null then
        if public.role_trash_visible(v_old_entry, v_role) and not (v_new_trash_ids ? v_id) then
          v_new_trash := v_new_trash || jsonb_build_array(v_old_entry);
          v_new_trash_ids := v_new_trash_ids || jsonb_build_array(v_id);
        end if;
      elsif jsonb_typeof(v_item->'patient') = 'object' and v_item->'patient'->>'id' is not null then
        v_pid := v_item->'patient'->>'id';
        select value into v_old_patient
        from jsonb_array_elements(v_old_patients)
        where value->>'id' = v_pid
        limit 1;
        if v_old_patient is not null
          and public.role_patient_visible(v_old_patient, v_old_requests, v_role)
          and ((v_old_patient->>'stage') = v_role or v_role in ('er', 'ward'))
        then
          v_bundle := v_item;
          -- Preserve hidden requests/notifications/activities in the trash bundle for restore.
          for v_prop_entry in select value from jsonb_array_elements(v_old_requests) where value->>'patientId' = v_pid loop
            if not exists (
              select 1 from jsonb_array_elements(coalesce(v_bundle->'requests', '[]'::jsonb)) x
              where x->>'id' = v_prop_entry->>'id'
            ) then
              v_bundle := jsonb_set(v_bundle, '{requests}', coalesce(v_bundle->'requests', '[]'::jsonb) || jsonb_build_array(v_prop_entry));
            end if;
          end loop;
          for v_prop_entry in select value from jsonb_array_elements(v_old_notifications) where value->>'patientId' = v_pid loop
            if not exists (
              select 1 from jsonb_array_elements(coalesce(v_bundle->'notifications', '[]'::jsonb)) x
              where x->>'id' = v_prop_entry->>'id'
            ) then
              v_bundle := jsonb_set(v_bundle, '{notifications}', coalesce(v_bundle->'notifications', '[]'::jsonb) || jsonb_build_array(v_prop_entry));
            end if;
          end loop;
          for v_prop_entry in select value from jsonb_array_elements(v_old_activity) where value->>'patientId' = v_pid loop
            if not exists (
              select 1 from jsonb_array_elements(coalesce(v_bundle->'activity', '[]'::jsonb)) x
              where x->>'id' = v_prop_entry->>'id'
            ) then
              v_bundle := jsonb_set(v_bundle, '{activity}', coalesce(v_bundle->'activity', '[]'::jsonb) || jsonb_build_array(v_prop_entry));
            end if;
          end loop;
          if not (v_new_trash_ids ? v_id) then
            v_new_trash := v_new_trash || jsonb_build_array(v_bundle);
            v_new_trash_ids := v_new_trash_ids || jsonb_build_array(v_id);
          end if;
        else
          raise exception 'You do not have permission to delete this patient.';
        end if;
      end if;
    end if;
  end loop;

  for v_record in
    select value as item from jsonb_array_elements(v_old_trash)
  loop
    v_item := v_record.item;
    v_id := v_item->>'id';
    if public.role_trash_visible(v_item, v_role) then
      if not (v_prop_trash_ids ? v_id) then
        if v_new_patient_ids ? (v_item->'patient'->>'id') then
          v_restored_bundles := v_restored_bundles || jsonb_build_array(v_item);
        end if;
      end if;
    else
      if not (v_new_trash_ids ? v_id) then
        v_new_trash := v_new_trash || jsonb_build_array(v_item);
        v_new_trash_ids := v_new_trash_ids || jsonb_build_array(v_id);
      end if;
    end if;
  end loop;

  for v_id in select jsonb_array_elements_text(v_removed_visible_ids) loop
    if not exists (
      select 1 from jsonb_array_elements(v_new_trash) t
      where t->'patient'->>'id' = v_id
    ) then
      raise exception 'Removing a live patient requires moving it to Trash.';
    end if;
  end loop;

  v_restored_request_ids := coalesce((
    select jsonb_agg(r->>'id')
    from jsonb_array_elements(v_restored_bundles) b,
         jsonb_array_elements(coalesce(b->'requests', '[]'::jsonb)) r
  ), '[]'::jsonb);
  v_restored_activity_ids := coalesce((
    select jsonb_agg(a->>'id')
    from jsonb_array_elements(v_restored_bundles) b,
         jsonb_array_elements(coalesce(b->'activity', '[]'::jsonb)) a
  ), '[]'::jsonb);
  v_restored_notification_ids := coalesce((
    select jsonb_agg(n->>'id')
    from jsonb_array_elements(v_restored_bundles) b,
         jsonb_array_elements(coalesce(b->'notifications', '[]'::jsonb)) n
  ), '[]'::jsonb);

  -- Requests: departments can create their own requests and act on involved requests only.
  for v_item in select value from jsonb_array_elements(v_prop_requests) loop
    if jsonb_typeof(v_item) = 'object' and v_item->>'id' is not null then
      v_id := v_item->>'id';
      select value into v_old_entry
      from jsonb_array_elements(v_old_requests)
      where value->>'id' = v_id
      limit 1;

      if v_old_entry is not null then
        if (v_old_entry->>'from' = v_role or v_old_entry->>'to' = v_role)
          and not (v_removed_visible_ids ? coalesce(v_old_entry->>'patientId', ''))
        then
          if coalesce(v_item->>'from', '') <> coalesce(v_old_entry->>'from', '')
            or coalesce(v_item->>'to', '') <> coalesce(v_old_entry->>'to', '')
            or coalesce(v_item->>'patientId', '') <> coalesce(v_old_entry->>'patientId', '')
            or coalesce(v_item->>'type', '') <> coalesce(v_old_entry->>'type', '')
            or coalesce(v_item->>'createdAt', '') <> coalesce(v_old_entry->>'createdAt', '')
            or coalesce(v_item->>'note', '') <> coalesce(v_old_entry->>'note', '')
            or coalesce(v_item->>'priority', '') <> coalesce(v_old_entry->>'priority', '')
          then
            raise exception 'Existing request details cannot be changed.';
          end if;
          if coalesce(v_item->>'status', '') not in ('new','accepted','declined','done','cancelled') then
            raise exception 'Invalid request status.';
          end if;
          if not (v_new_request_ids ? v_id) then
            v_new_requests := v_new_requests || jsonb_build_array(v_item);
            v_new_request_ids := v_new_request_ids || jsonb_build_array(v_id);
          end if;
        end if;
      else
        if v_restored_request_ids ? v_id then
          if not (v_new_request_ids ? v_id) then
            v_new_requests := v_new_requests || jsonb_build_array(v_item);
            v_new_request_ids := v_new_request_ids || jsonb_build_array(v_id);
          end if;
        else
          if (v_item->>'from') = v_role
            and public.is_department_key(v_item->>'to')
            and (v_item->>'to') <> v_role
            and (v_item->>'status') = 'new'
            and (v_proposed_patient_ids ? (v_item->>'patientId'))
          then
            if not (v_new_request_ids ? v_id) then
              v_new_requests := v_new_requests || jsonb_build_array(v_item);
              v_new_request_ids := v_new_request_ids || jsonb_build_array(v_id);
            end if;
          else
            raise exception 'You can only create requests from your department for accessible patients.';
          end if;
        end if;
      end if;
    end if;
  end loop;

  for v_record in
    select value as item from jsonb_array_elements(v_old_requests)
  loop
    v_item := v_record.item;
    v_id := v_item->>'id';
    if not (v_new_request_ids ? v_id) and not (v_removed_visible_ids ? coalesce(v_item->>'patientId', '')) then
      v_new_requests := v_new_requests || jsonb_build_array(v_item);
      v_new_request_ids := v_new_request_ids || jsonb_build_array(v_id);
    end if;
  end loop;

  -- Activity: append-only; existing entries are immutable.
  for v_item in select value from jsonb_array_elements(v_prop_activity) loop
    if jsonb_typeof(v_item) = 'object' and v_item->>'id' is not null then
      v_id := v_item->>'id';
      if not exists (
        select 1 from jsonb_array_elements(v_old_activity)
        where value->>'id' = v_id
      ) then
        if v_restored_activity_ids ? v_id then
          if not (v_new_activity_ids ? v_id) then
            v_new_activity := v_new_activity || jsonb_build_array(v_item);
            v_new_activity_ids := v_new_activity_ids || jsonb_build_array(v_id);
          end if;
        elsif (v_item->>'dept') = v_role and (v_proposed_patient_ids ? (v_item->>'patientId')) then
          if not (v_new_activity_ids ? v_id) then
            v_new_activity := v_new_activity || jsonb_build_array(v_item);
            v_new_activity_ids := v_new_activity_ids || jsonb_build_array(v_id);
          end if;
        else
          raise exception 'Invalid activity entry.';
        end if;
      end if;
    end if;
  end loop;

  for v_record in
    select value as item from jsonb_array_elements(v_old_activity)
  loop
    v_item := v_record.item;
    v_id := v_item->>'id';
    if not (v_new_activity_ids ? v_id) and not (v_removed_visible_ids ? coalesce(v_item->>'patientId', '')) then
      v_new_activity := v_new_activity || jsonb_build_array(v_item);
      v_new_activity_ids := v_new_activity_ids || jsonb_build_array(v_id);
    end if;
  end loop;

  -- Notifications: new notifications are allowed from actions; existing can only toggle read for the recipient.
  for v_item in select value from jsonb_array_elements(v_prop_notifications) loop
    if jsonb_typeof(v_item) = 'object' and v_item->>'id' is not null then
      v_id := v_item->>'id';
      if not exists (
        select 1 from jsonb_array_elements(v_old_notifications)
        where value->>'id' = v_id
      ) then
        if v_restored_notification_ids ? v_id or public.is_department_key(v_item->>'to') then
          if not (v_new_notification_ids ? v_id) then
            v_new_notifications := v_new_notifications || jsonb_build_array(v_item);
            v_new_notification_ids := v_new_notification_ids || jsonb_build_array(v_id);
          end if;
        else
          raise exception 'Invalid notification recipient.';
        end if;
      end if;
    end if;
  end loop;

  for v_record in
    select value as item, ordinality as ord from jsonb_array_elements(v_old_notifications) with ordinality
  loop
    v_item := v_record.item;
    v_id := v_item->>'id';
    if not (v_removed_visible_ids ? coalesce(v_item->>'patientId', '')) then
      if (v_item->>'to') = v_role then
        select value into v_prop_entry
        from jsonb_array_elements(v_prop_notifications)
        where value->>'id' = v_id
        limit 1;
        if v_prop_entry is not null and coalesce((v_prop_entry->>'read')::boolean, false) then
          v_item := jsonb_set(v_item, '{read}', 'true'::jsonb);
        end if;
      end if;
      if not (v_new_notification_ids ? v_id) then
        v_new_notifications := v_new_notifications || jsonb_build_array(v_item);
        v_new_notification_ids := v_new_notification_ids || jsonb_build_array(v_id);
      end if;
    end if;
  end loop;

  v_new := jsonb_build_object(
    'version', coalesce((v_old->>'version')::integer, 2),
    'seq', v_seq,
    'patients', v_new_patients,
    'requests', v_new_requests,
    'activity', v_new_activity,
    'notifications', v_new_notifications,
    'trash', v_new_trash
  );

  v_patient_changes := coalesce((
    select jsonb_agg(distinct id) from (
      select x->>'id' as id
      from jsonb_array_elements(v_new_patients) x
      where not exists (
        select 1 from jsonb_array_elements(v_old_patients) o
        where o->>'id' = x->>'id' and o = x
      )
      union
      select o->>'id' as id
      from jsonb_array_elements(v_old_patients) o
      where not exists (
        select 1 from jsonb_array_elements(v_new_patients) n
        where n->>'id' = o->>'id' and n = o
      )
    ) s where id is not null
  ), '[]'::jsonb);

  v_request_changes := coalesce((
    select jsonb_agg(distinct id) from (
      select x->>'id' as id
      from jsonb_array_elements(v_new_requests) x
      where not exists (
        select 1 from jsonb_array_elements(v_old_requests) o
        where o->>'id' = x->>'id' and o = x
      )
      union
      select o->>'id' as id
      from jsonb_array_elements(v_old_requests) o
      where not exists (
        select 1 from jsonb_array_elements(v_new_requests) n
        where n->>'id' = o->>'id' and n = o
      )
    ) s where id is not null
  ), '[]'::jsonb);

  v_activity_changes := coalesce((
    select jsonb_agg(distinct id) from (
      select x->>'id' as id
      from jsonb_array_elements(v_new_activity) x
      where not exists (
        select 1 from jsonb_array_elements(v_old_activity) o
        where o->>'id' = x->>'id' and o = x
      )
    ) s where id is not null
  ), '[]'::jsonb);

  v_notification_changes := coalesce((
    select jsonb_agg(distinct id) from (
      select x->>'id' as id
      from jsonb_array_elements(v_new_notifications) x
      where not exists (
        select 1 from jsonb_array_elements(v_old_notifications) o
        where o->>'id' = x->>'id' and o = x
      )
    ) s where id is not null
  ), '[]'::jsonb);

  v_trash_changes := coalesce((
    select jsonb_agg(distinct id) from (
      select x->>'id' as id
      from jsonb_array_elements(v_new_trash) x
      where not exists (
        select 1 from jsonb_array_elements(v_old_trash) o
        where o->>'id' = x->>'id' and o = x
      )
      union
      select o->>'id' as id
      from jsonb_array_elements(v_old_trash) o
      where not exists (
        select 1 from jsonb_array_elements(v_new_trash) n
        where n->>'id' = o->>'id' and n = o
      )
    ) s where id is not null
  ), '[]'::jsonb);

  if jsonb_array_length(v_patient_changes) = 0
    and jsonb_array_length(v_request_changes) = 0
    and jsonb_array_length(v_activity_changes) = 0
    and jsonb_array_length(v_notification_changes) = 0
    and jsonb_array_length(v_trash_changes) = 0
    and (v_new->'seq') = (v_old->'seq')
  then
    return public.get_workspace_state(p_role);
  end if;

  v_details := jsonb_build_object(
    'role', v_role,
    'patients_changed', v_patient_changes,
    'requests_changed', v_request_changes,
    'activity_added', v_activity_changes,
    'notifications_changed', v_notification_changes,
    'trash_changed', v_trash_changes
  );

  perform public.persist_workspace_state(
    v_hospital, v_new, v_profile.id, v_profile.email, v_profile.department, v_role,
    'save_workspace', v_details
  );
  return public.get_workspace_state(p_role);
end;
$$;
revoke all on function public.save_workspace_state(jsonb, text) from public, anon;
grant execute on function public.save_workspace_state(jsonb, text) to authenticated;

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
    insert into public.workspace_meta (hospital_id, version, seq)
      values (new_hospital_id, 2, public.empty_workspace_state()->'seq')
      on conflict (hospital_id) do nothing;
    insert into public.workspace_revisions (hospital_id, revision, updated_at)
      values (new_hospital_id, 1, now())
      on conflict (hospital_id) do nothing;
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

do $$
declare
  r record;
  v_state jsonb;
begin
  for r in select id from public.hospitals loop
    if not exists (select 1 from public.workspace_meta where hospital_id = r.id) then
      select state into v_state from public.workspaces where id = r.id;
      if v_state is null then
        v_state := public.empty_workspace_state();
      end if;
      perform public.persist_workspace_state(r.id, v_state, null, null, null, 'migration', 'initial_import', '{}'::jsonb);
    end if;
  end loop;
end $$;

do $$ begin
  alter publication supabase_realtime add table public.workspace_revisions;
exception when duplicate_object then null;
end $$;
