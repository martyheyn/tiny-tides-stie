import type Stripe from 'stripe'
import { stripe } from './Stripe'
import { createServiceRoleClient } from './SupabaseServer'
import {
  availableDates,
  type PaidTummyTimeDate,
} from './tummyTimeSchedule'
import {
  emailTummyTimeConfirmation,
  recordTummyTimeSignup,
  type TummyTimeSignup,
} from './tummyTimeSignup'

const TABLE = 'tummy_time_paid_signup'
const SIGNUP_TYPE = 'tummy_time'

// Stripe's minimum session lifetime is 30 minutes; the extra minute absorbs
// clock differences. The hold outlasts it so a spot isn't given away between
// a last-second payment and us hearing about it.
const CHECKOUT_MINUTES = 31
const HOLD_MINUTES = 40

// How long one caller has to finish writing to Airtable before another may retry.
const RECORDING_CLAIM_MS = 2 * 60 * 1000

const isTestMode = import.meta.env.STRIPE_SECRET_KEY?.startsWith('sk_test_')

export type SpotCounts = Record<string, { taken: number; capacity: number }>

// Spots taken for each limited date, including ones held by people who are
// paying right now.
export async function getSpotCounts(): Promise<SpotCounts> {
  const supabase = createServiceRoleClient()
  const counts: SpotCounts = {}

  for (const date of availableDates) {
    if (!date.paid) continue

    const { count, error } = await supabase
      .from(TABLE)
      .select('id', { count: 'exact', head: true })
      .eq('event_date', date.value)
      .or(`status.eq.paid,hold_expires_at.gt.${new Date().toISOString()}`)
    if (error) {
      throw new Error(`Spot count failed for ${date.value}: ${error.message}`)
    }

    counts[date.value] = {
      taken: Math.min(count ?? 0, date.paid.capacity),
      capacity: date.paid.capacity,
    }
  }

  return counts
}

// Ends an unpaid checkout and frees its spot. The Stripe session is expired
// first: if that fails (already paid, or Stripe is unreachable) the spot stays
// held, so nobody can pay for a spot that was given away.
async function releaseHold(id: string, sessionId: string | null) {
  if (sessionId) {
    try {
      await stripe.checkout.sessions.expire(sessionId)
    } catch (error: any) {
      console.warn(`Tummy Time hold ${id} not released:`, error.message)
      return
    }
  }

  const { error } = await createServiceRoleClient()
    .from(TABLE)
    .delete()
    .eq('id', id)
    .eq('status', 'pending')
  if (error) {
    console.error(`Failed to delete Tummy Time hold ${id}:`, error.message)
  }
}

// Called when the parent uses Stripe's back link.
export async function cancelPaidSignup(id: string): Promise<void> {
  const { data, error } = await createServiceRoleClient()
    .from(TABLE)
    .select('id, stripe_session_id')
    .eq('id', id)
    .eq('status', 'pending')
    .maybeSingle()
  if (error) {
    console.error(`Tummy Time hold lookup failed for ${id}:`, error.message)
    return
  }
  if (data) await releaseHold(data.id, data.stripe_session_id)
}

// Holds a spot and creates its Stripe checkout page. Returns null when full.
export async function startPaidSignup(
  signup: TummyTimeSignup,
  date: PaidTummyTimeDate,
  origin: string,
): Promise<string | null> {
  const supabase = createServiceRoleClient()
  const email = signup.email.trim().toLowerCase()

  // Someone who left Stripe with the browser's back button and is trying
  // again shouldn't hold two spots.
  const { data: earlierHolds, error: holdsError } = await supabase
    .from(TABLE)
    .select('id, stripe_session_id')
    .eq('event_date', date.value)
    .eq('email', email)
    .eq('status', 'pending')
    .gt('hold_expires_at', new Date().toISOString())
  if (holdsError) {
    throw new Error(`Earlier holds lookup failed: ${holdsError.message}`)
  }
  for (const hold of earlierHolds) {
    await releaseHold(hold.id, hold.stripe_session_id)
  }

  const { data: signupId, error: reserveError } = await supabase.rpc(
    'reserve_tummy_time_spot',
    {
      p_event_date: date.value,
      p_capacity: date.paid.capacity,
      p_email: email,
      p_form_data: signup,
      p_hold_minutes: HOLD_MINUTES,
    },
  )
  if (reserveError) {
    throw new Error(`Reserving a spot failed: ${reserveError.message}`)
  }
  if (!signupId) return null

  let session: Stripe.Checkout.Session | undefined
  try {
    const metadata = { signup_type: SIGNUP_TYPE, signup_id: signupId }

    session = await stripe.checkout.sessions.create({
      mode: 'payment',
      // Cards (and Apple/Google Pay) confirm immediately. Bank debits can take
      // days, which would leave a spot neither paid nor free.
      payment_method_types: ['card'],
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: 'usd',
            unit_amount: date.paid.priceCents,
            // The product only exists in live mode, so test mode describes
            // it inline instead.
            ...(isTestMode
              ? { product_data: { name: `${date.location} Tummy Time Group` } }
              : { product: date.paid.stripeProductId }),
          },
        },
      ],
      customer_email: signup.email,
      metadata,
      payment_intent_data: {
        description: `Tummy Time at ${date.location}, ${date.value}`,
        metadata,
      },
      expires_at: Math.floor(Date.now() / 1000) + CHECKOUT_MINUTES * 60,
      success_url: `${origin}/tummy-time-confirmed?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/api/tummy-time-cancel?signup=${signupId}`,
    })

    const { error } = await supabase
      .from(TABLE)
      .update({ stripe_session_id: session.id })
      .eq('id', signupId)
    if (error) throw new Error(`Saving session id failed: ${error.message}`)
    if (!session.url) throw new Error('Stripe returned no checkout URL')

    return session.url
  } catch (error) {
    await releaseHold(signupId, session?.id ?? null)
    throw error
  }
}

export function isTummyTimeCheckout(session: Stripe.Checkout.Session): boolean {
  return session.metadata?.signup_type === SIGNUP_TYPE
}

// Submits a paid sign-up: marks the spot paid, saves it to Airtable and emails
// the parent. The Stripe webhook and the confirmation page both call this, so
// the sign-up goes through even if the parent closes the tab after paying.
// Safe to repeat: only one caller at a time can claim the Airtable write.
export async function completePaidSignup(
  session: Stripe.Checkout.Session,
): Promise<void> {
  const id = session.metadata?.signup_id
  if (!isTummyTimeCheckout(session) || !id) {
    throw new Error(`Checkout session ${session.id} is not a Tummy Time sign-up`)
  }
  if (session.payment_status !== 'paid') {
    throw new Error(`Checkout session ${session.id} is not paid`)
  }

  const supabase = createServiceRoleClient()

  // Separate from the Airtable step so the spot counts as paid even if
  // Airtable is down.
  const { error: paidError } = await supabase
    .from(TABLE)
    .update({ status: 'paid', paid_at: new Date().toISOString() })
    .eq('id', id)
    .eq('status', 'pending')
  if (paidError) {
    throw new Error(`Marking sign-up ${id} paid failed: ${paidError.message}`)
  }

  const staleClaim = new Date(Date.now() - RECORDING_CLAIM_MS).toISOString()
  const { data: claimed, error: claimError } = await supabase
    .from(TABLE)
    .update({ recording_started_at: new Date().toISOString() })
    .eq('id', id)
    .is('airtable_record_id', null)
    .or(`recording_started_at.is.null,recording_started_at.lt.${staleClaim}`)
    .select('form_data')
    .maybeSingle()
  if (claimError) {
    throw new Error(`Claiming sign-up ${id} failed: ${claimError.message}`)
  }

  if (!claimed) {
    const { data: existing, error } = await supabase
      .from(TABLE)
      .select('airtable_record_id')
      .eq('id', id)
      .maybeSingle()
    if (error) throw new Error(`Sign-up ${id} lookup failed: ${error.message}`)
    if (existing?.airtable_record_id) return
    // Thrown so Stripe retries the webhook, in case the other caller fails.
    throw new Error(
      existing
        ? `Sign-up ${id} is already being recorded`
        : `Paid sign-up ${id} not found`,
    )
  }

  const signup = claimed.form_data as TummyTimeSignup

  let recordId: string
  try {
    recordId = await recordTummyTimeSignup(signup)
  } catch (error) {
    await supabase
      .from(TABLE)
      .update({ recording_started_at: null })
      .eq('id', id)
    throw error
  }

  const { error: doneError } = await supabase
    .from(TABLE)
    .update({ airtable_record_id: recordId, form_data: null })
    .eq('id', id)
  if (doneError) {
    console.error(`Saving Airtable id for ${id} failed:`, doneError.message)
  }

  await emailTummyTimeConfirmation(signup)
}
