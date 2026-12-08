-- Failed sign-in code sends from POST /api/auth/magiclink. Vercel (Hobby)
-- keeps runtime logs for an hour and Supabase (free) keeps Auth logs for a
-- day, so this is the permanent record for tracing "Code not sent" reports.
--
-- For SMTP failures Supabase returns a 500 with no detail (error_message is
-- '{}'); the real cause is in Supabase Logs → Auth around created_at, while
-- it's still retained.
--
-- Separate from otp_request_log so failed sends don't count toward its rate
-- limits. Written only via the service-role client, same pattern as
-- otp_request_log.

create table public.otp_send_failure (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  ip text,
  status integer,
  error_code text,
  error_message text,
  created_at timestamptz not null default now()
);

create index otp_send_failure_created_at_idx on public.otp_send_failure (created_at);

alter table public.otp_send_failure enable row level security;
-- No policies: inaccessible to anon/authenticated clients, service-role only.
