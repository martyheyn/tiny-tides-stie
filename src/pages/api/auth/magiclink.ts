import type { APIRoute } from 'astro'
import { createBEClient, createServiceRoleClient } from '../../../lib/SupabaseServer'

const EMAIL_COOLDOWN_MS = 60 * 1000
const IP_WINDOW_MS = 60 * 60 * 1000
const IP_REQUEST_LIMIT = 20

export const POST: APIRoute = async ({ request, cookies }) => {
  const body = await request.json()
  // Normalize so `Jane@x.com` and `jane@x.com ` share one rate-limit bucket
  // and one Supabase user.
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''

  const supabase = createBEClient({ request, cookies })

  if (!email) {
    return new Response('Email is required', { status: 400 })
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
  const serviceClient = createServiceRoleClient()

  const { count: recentForEmail } = await serviceClient
    .from('otp_request_log')
    .select('id', { count: 'exact', head: true })
    .eq('email', email)
    .gte('created_at', new Date(Date.now() - EMAIL_COOLDOWN_MS).toISOString())

  if ((recentForEmail ?? 0) > 0) {
    return new Response('Please wait a minute before requesting another code.', { status: 429 })
  }

  const { count: recentForIp } = await serviceClient
    .from('otp_request_log')
    .select('id', { count: 'exact', head: true })
    .eq('ip', ip)
    .gte('created_at', new Date(Date.now() - IP_WINDOW_MS).toISOString())

  if ((recentForIp ?? 0) >= IP_REQUEST_LIMIT) {
    return new Response('Too many requests. Please try again later.', { status: 429 })
  }

  // The email template builds the fallback link as
  // `{{ .RedirectTo }}&token_hash=...&type=email`, so this must always end in
  // a query string (hence `next=` even when empty).
  let next = ''

  const referer = request.headers.get('referer')

  if (referer) {
    try {
      const refUrl = new URL(referer)
      refUrl.searchParams.delete('auth_error')
      next = (refUrl.pathname + refUrl.search).slice(1)
    } catch (e) {
      console.warn('Invalid referer header:', referer)
    }
  }

  const redirectTo = `${request.headers.get('origin')}/auth/confirm?next=${encodeURIComponent(next)}`

  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      emailRedirectTo: redirectTo,
    },
  })

  if (error) {
    console.error('[magiclink] signInWithOtp failed', {
      email,
      redirectTo,
      status: error.status,
      code: error.code,
      message: error.message,
      timestamp: new Date().toISOString(),
    })

    // The console log above expires within an hour on Vercel Hobby, so keep
    // a permanent record. A separate table from otp_request_log so failed
    // sends don't trip the rate limits above.
    const { error: recordError } = await serviceClient
      .from('otp_send_failure')
      .insert({
        email,
        ip,
        status: error.status ?? null,
        error_code: error.code ?? null,
        error_message: error.message,
      })

    if (recordError) {
      console.error('[magiclink] could not record send failure', {
        code: recordError.code,
        message: recordError.message,
      })
    }

    return new Response(error.message, { status: 400 })
  }

  await serviceClient.from('otp_request_log').insert({ email, ip })

  return new Response(
    JSON.stringify({ message: 'Code sent! Check your email.' }),
    { status: 200 },
  )
}
