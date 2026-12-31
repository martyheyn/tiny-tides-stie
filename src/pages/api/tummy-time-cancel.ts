import type { APIRoute } from 'astro'
import { cancelPaidSignup } from '../../lib/tummyTimePaidSignup'

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

// Stripe's back link lands here: free the held spot right away, then return
// to the sign-up form (which restores the parent's answers).
export const GET: APIRoute = async ({ url, redirect }) => {
  const id = url.searchParams.get('signup')
  if (id && UUID.test(id)) {
    await cancelPaidSignup(id)
  }
  return redirect('/groups?tummy-time=cancelled#tummy-time')
}
