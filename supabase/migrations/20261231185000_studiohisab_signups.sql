begin;

create table public.studiohisab_signups (
  email text primary key,
  signed_up_utc timestamptz not null default now(),
  constraint studiohisab_valid_address check (
    length(email) between 5 and 254 and email = lower(btrim(email))
    and email ~ '^[^@[:space:]]+@[^@[:space:]]+[.][a-z]{2,63}$'
  )
);

alter table public.studiohisab_signups enable row level security;
revoke all on table public.studiohisab_signups from public, anon, authenticated, service_role;
grant select, insert on table public.studiohisab_signups to service_role;
create index studiohisab_signup_order on public.studiohisab_signups (signed_up_utc, email);

commit;
