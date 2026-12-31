-- Private encrypted workspace vault. No imports and no changes to existing tables.
create table public.agency_owner_vaults (
  tenant_id uuid primary key,
  revision uuid not null default gen_random_uuid(),
  ciphertext text not null check (octet_length(ciphertext) between 64 and 5000000)
);
alter table public.agency_owner_vaults enable row level security;
alter table public.agency_owner_vaults force row level security;
revoke all on table public.agency_owner_vaults from public, anon, authenticated, service_role;
grant select, insert (tenant_id, ciphertext), update (ciphertext, revision)
  on table public.agency_owner_vaults to authenticated;

-- ALL applies the same condition to old and new rows. No DELETE grant.
create policy agency_owner_only on public.agency_owner_vaults
  for all to authenticated
  using (
    exists (
      select 1 from public.memberships m
      where m.tenant_id = agency_owner_vaults.tenant_id
        and m.user_id = (select auth.uid())
        and m.role = 'owner'
        and encode(sha256(convert_to(m.user_id::text || ':' || m.tenant_id::text, 'UTF8')), 'hex')
          = 'f8abde6060e9d91e5535ac26defe8924c0fdfffe93487a460076d4801c4f6e03'
    )
  );
