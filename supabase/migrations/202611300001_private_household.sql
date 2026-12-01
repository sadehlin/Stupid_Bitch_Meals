-- Staged only. Apply in an explicitly approved isolated Supabase project first.
begin;

create table public.ss_households (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);

create table public.ss_household_members (
  household_id uuid not null references public.ss_households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key (household_id,user_id),
  unique (user_id)
);

create table public.ss_household_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.ss_households(id) on delete cascade,
  kind text not null check (kind in ('shop','event','task')),
  title text not null check (char_length(btrim(title)) between 1 and 180),
  note text check (char_length(note) <= 500),
  event_date date check (event_date between '2000-01-01'::date and '2099-12-31'::date),
  start_time time,
  end_time time,
  assigned_to text check (assigned_to in ('both','one','two')),
  done boolean not null default false,
  created_at timestamptz not null default now(),
  revision integer not null default 1 check (revision > 0),
  constraint ss_valid_item_shape check (
    (kind = 'shop' and event_date is null and assigned_to is null and note is null and start_time is null and end_time is null)
    or (kind = 'task' and assigned_to is not null and note is null and start_time is null and end_time is null)
    or (kind = 'event' and event_date is not null and assigned_to is not null and not done and
        (end_time is null or (start_time is not null and end_time > start_time)))
  )
);

create index ss_items_by_house on public.ss_household_items (household_id,created_at,id);

alter table public.ss_households enable row level security;
alter table public.ss_household_members enable row level security;
alter table public.ss_household_items enable row level security;

-- Override inherited Supabase default grants. No account can add/alter memberships through the Data API.
revoke all on table public.ss_households,public.ss_household_members,public.ss_household_items from public,anon,authenticated;
grant select on public.ss_household_members to authenticated;
grant select,delete on public.ss_household_items to authenticated;
grant insert (id,household_id,kind,title,note,event_date,start_time,end_time,assigned_to,done) on public.ss_household_items to authenticated;
grant update (title,note,event_date,start_time,end_time,assigned_to,done) on public.ss_household_items to authenticated;

create policy ss_members_read_own on public.ss_household_members for select to authenticated
  using (user_id = (select auth.uid()));
create policy ss_items_read on public.ss_household_items for select to authenticated
  using (household_id in (select household_id from public.ss_household_members where user_id = (select auth.uid())));
create policy ss_items_add on public.ss_household_items for insert to authenticated
  with check (household_id in (select household_id from public.ss_household_members where user_id = (select auth.uid())));
create policy ss_items_change on public.ss_household_items for update to authenticated
  using (household_id in (select household_id from public.ss_household_members where user_id = (select auth.uid())))
  with check (household_id in (select household_id from public.ss_household_members where user_id = (select auth.uid())));
create policy ss_items_remove on public.ss_household_items for delete to authenticated
  using (household_id in (select household_id from public.ss_household_members where user_id = (select auth.uid())));

create function public.ss_next_item_revision() returns trigger
  language plpgsql set search_path = '' as $$
begin
  new.revision := old.revision + 1;
  return new;
end;
$$;
revoke all on function public.ss_next_item_revision() from public,anon,authenticated;
create trigger ss_item_revision before update on public.ss_household_items
  for each row execute function public.ss_next_item_revision();

commit;
