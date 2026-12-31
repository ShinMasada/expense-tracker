create table if not exists public.outlay_expenses (
  owner_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null,
  updated_at timestamptz not null,
  payload jsonb not null default '{}'::jsonb,
  receipt_path text,
  deleted boolean not null default false,
  primary key (owner_id, id)
);

alter table public.outlay_expenses enable row level security;
revoke all on public.outlay_expenses from public, anon;
grant select, insert, update on public.outlay_expenses to authenticated;

drop policy if exists outlay_expenses_select on public.outlay_expenses;
create policy outlay_expenses_select on public.outlay_expenses
for select to authenticated using (owner_id = (select auth.uid()));

drop policy if exists outlay_expenses_insert on public.outlay_expenses;
create policy outlay_expenses_insert on public.outlay_expenses
for insert to authenticated with check (owner_id = (select auth.uid()));

drop policy if exists outlay_expenses_update on public.outlay_expenses;
create policy outlay_expenses_update on public.outlay_expenses
for update to authenticated
using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()));

insert into storage.buckets (id, name, public)
values ('expense-receipts', 'expense-receipts', false)
on conflict (id) do update set public = false;

drop policy if exists outlay_receipts_select on storage.objects;
create policy outlay_receipts_select on storage.objects
for select to authenticated using (
  bucket_id = 'expense-receipts'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists outlay_receipts_insert on storage.objects;
create policy outlay_receipts_insert on storage.objects
for insert to authenticated with check (
  bucket_id = 'expense-receipts'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists outlay_receipts_delete on storage.objects;
create policy outlay_receipts_delete on storage.objects
for delete to authenticated using (
  bucket_id = 'expense-receipts'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create or replace function public.outlay_save_expense(
  p_id uuid,
  p_updated_at timestamptz,
  p_payload jsonb,
  p_deleted boolean,
  p_replace_receipt boolean,
  p_receipt_path text
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner uuid := auth.uid();
  previous public.outlay_expenses;
  saved public.outlay_expenses;
begin
  if owner is null then
    raise exception 'Sign in to save this expense.';
  end if;
  if p_receipt_path is not null and (
    split_part(p_receipt_path, '/', 1) <> owner::text
    or split_part(p_receipt_path, '/', 2) <> p_id::text
  ) then
    raise exception 'Receipt path does not match the expense.';
  end if;

  -- Serialize writes to the same expense so old receipt paths are safe to clean up.
  perform pg_advisory_xact_lock(hashtext(owner::text), hashtext(p_id::text));

  select * into previous from public.outlay_expenses
    where owner_id = owner and id = p_id;

  if found and (
    previous.updated_at >= p_updated_at
    or previous.deleted
    or (not p_deleted and previous.payload->>'scanCompletedBy' = 'manual'
      and p_payload->>'scanCompletedBy' = 'ocr')
  ) then
    return to_jsonb(previous);
  end if;

  insert into public.outlay_expenses (owner_id, id, updated_at, payload, receipt_path, deleted)
  values (
    owner, p_id, p_updated_at, case when p_deleted then '{}'::jsonb else p_payload end,
    case when p_deleted then null when p_replace_receipt then p_receipt_path else previous.receipt_path end,
    p_deleted
  )
  on conflict (owner_id, id) do update
    set updated_at = excluded.updated_at,
        payload = excluded.payload,
        receipt_path = excluded.receipt_path,
        deleted = excluded.deleted
  returning * into saved;

  return to_jsonb(saved) || jsonb_build_object('previous_receipt_path', previous.receipt_path);
end;
$$;

revoke all on function public.outlay_save_expense(uuid, timestamptz, jsonb, boolean, boolean, text) from public, anon;
grant execute on function public.outlay_save_expense(uuid, timestamptz, jsonb, boolean, boolean, text) to authenticated;
