-- Manual rollback only after separate authorization. Never discard an existing vault.
begin;
set local row_security = off;
set local lock_timeout = '3s';
lock table public.agency_owner_vaults in access exclusive mode;
do $guard$
begin
  if exists (select 1 from public.agency_owner_vaults) then
    raise exception 'Abbruch: Kartei enthält Daten. Sicherung und Wiederherstellung zuerst prüfen.';
  end if;
end;
$guard$;
drop table public.agency_owner_vaults restrict;
commit;
