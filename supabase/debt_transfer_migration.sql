-- =====================================================================
-- MANUAL DEBT TRANSFER ("AUTO SETTLE") MIGRATION
-- Safe, additive, and idempotent. Does not drop or alter existing data.
-- Run this in Supabase SQL Editor.
-- =====================================================================

-- 1. Add allow_debt_transfer toggle column to groups (default false)
alter table public.groups
  add column if not exists allow_debt_transfer boolean not null default false;

-- 2. Extend notification_type enum so creditor & new debtor can be notified
alter type public.notification_type add value if not exists 'debt_transfer';

-- 3. Create debt_transfers table
create table if not exists public.debt_transfers (
  id             uuid primary key default gen_random_uuid(),
  group_id       uuid not null references public.groups(id) on delete cascade,
  middle_user_id uuid not null references auth.users(id) on delete cascade,
  creditor_id    uuid not null references auth.users(id) on delete cascade,
  new_debtor_id  uuid not null references auth.users(id) on delete cascade,
  amount         numeric(12,2) not null check (amount > 0),
  note           text,
  created_at     timestamptz not null default now(),
  constraint debt_transfers_distinct_users check (
    middle_user_id <> creditor_id
    and middle_user_id <> new_debtor_id
    and new_debtor_id <> creditor_id
  )
);

create index if not exists debt_transfers_group_idx
  on public.debt_transfers (group_id, created_at desc);
create index if not exists debt_transfers_middle_idx
  on public.debt_transfers (middle_user_id);
create index if not exists debt_transfers_creditor_idx
  on public.debt_transfers (creditor_id);
create index if not exists debt_transfers_new_debtor_idx
  on public.debt_transfers (new_debtor_id);

grant select, insert on public.debt_transfers to authenticated;
grant all on public.debt_transfers to service_role;

-- 4. Enable Row Level Security
alter table public.debt_transfers enable row level security;

-- Group members (or group creator) can read debt transfers in their group
drop policy if exists "dt_select_group_members" on public.debt_transfers;
create policy "dt_select_group_members"
  on public.debt_transfers for select to authenticated
  using (
    public.is_group_member(group_id, auth.uid())
    or exists (
      select 1 from public.groups g
      where g.id = group_id and g.created_by = auth.uid()
    )
  );

-- Only the middle user (transferring their own debt) can insert a transfer,
-- only when groups.allow_debt_transfer = true, and all 3 users are accepted members
drop policy if exists "dt_insert_authorized_member" on public.debt_transfers;
create policy "dt_insert_authorized_member"
  on public.debt_transfers for insert to authenticated
  with check (
    middle_user_id = auth.uid()
    and public.is_group_member(group_id, auth.uid())
    and public.is_group_member(group_id, creditor_id)
    and public.is_group_member(group_id, new_debtor_id)
    and exists (
      select 1 from public.groups g
      where g.id = group_id
        and g.allow_debt_transfer = true
    )
  );

-- 5. Enable Realtime updates for debt_transfers
do $$ begin
  alter publication supabase_realtime add table public.debt_transfers;
exception when duplicate_object then null; end $$;
