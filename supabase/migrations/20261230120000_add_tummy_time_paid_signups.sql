-- Spots in paid, limited-capacity Tummy Time groups (src/lib/tummyTimePaidSignup.ts).
--
-- A row is created as 'pending' when someone is sent to Stripe, which holds
-- their spot until hold_expires_at, and becomes 'paid' once Stripe confirms.
-- Spots taken = paid rows + pending rows whose hold hasn't expired.
--
-- form_data keeps the sign-up answers while the parent is on Stripe. It is
-- cleared once they are saved to Airtable, since it holds a child's details.
--
-- To free a spot after a refund, delete that person's row.
--
-- Server-only (service role). RLS on with no policies so the anon/auth keys
-- can't read or write it.

create table public.tummy_time_paid_signup (
  id uuid primary key default gen_random_uuid(),
  event_date text not null,            -- MM/DD/YYYY, matches availableDates `value`
  email text not null,
  status text not null default 'pending' check (status in ('pending', 'paid')),
  form_data jsonb,
  stripe_session_id text,
  hold_expires_at timestamptz not null,
  recording_started_at timestamptz,    -- claim, so only one caller writes to Airtable
  airtable_record_id text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

create index tummy_time_paid_signup_event_date_idx
  on public.tummy_time_paid_signup (event_date);

alter table public.tummy_time_paid_signup enable row level security;

-- Holds a spot and returns its id, or null when the group is full. The lock
-- makes simultaneous requests for one date take turns, so two people can't
-- both be given the last spot.
create or replace function public.reserve_tummy_time_spot(
  p_event_date text,
  p_capacity int,
  p_email text,
  p_form_data jsonb,
  p_hold_minutes int
)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_taken int;
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('tummy_time:' || p_event_date));

  -- Abandoned checkouts. Kept for a week so a late Stripe webhook retry can
  -- still find the answers of someone who did pay.
  delete from public.tummy_time_paid_signup
  where status = 'pending' and hold_expires_at < now() - interval '7 days';

  select count(*) into v_taken
  from public.tummy_time_paid_signup
  where event_date = p_event_date
    and (status = 'paid' or hold_expires_at > now());

  if v_taken >= p_capacity then
    return null;
  end if;

  insert into public.tummy_time_paid_signup (event_date, email, form_data, hold_expires_at)
  values (p_event_date, p_email, p_form_data, now() + make_interval(mins => p_hold_minutes))
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.reserve_tummy_time_spot(text, int, text, jsonb, int)
  from public, anon, authenticated;
grant execute on function public.reserve_tummy_time_spot(text, int, text, jsonb, int)
  to service_role;
