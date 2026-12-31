import type { APIRoute } from 'astro'
import { validEmail } from '../../utils/validInputs'
import { findPaidDates, hasUnknownDate } from '../../lib/tummyTimeSchedule'
import {
  emailTummyTimeConfirmation,
  recordTummyTimeSignup,
  type TummyTimeSignup,
} from '../../lib/tummyTimeSignup'
import { getSpotCounts, startPaidSignup } from '../../lib/tummyTimePaidSignup'

const hearAboutUsMap = (hearAboutUs: string) => {
  switch (hearAboutUs) {
    case 'google':
      return 'Google'
    case 'facebook':
      return 'Facebook'
    case 'instagram':
      return 'Instagram'
    case 'friend-family':
      return 'Friends or Family'
    case 'tummy-time':
      return 'Tummy Time'
    case 'other':
      return 'Other'
    default:
      return 'Other'
  }
}

// Spots taken per limited date, for the counter on the form.
export const GET: APIRoute = async () => {
  try {
    return new Response(JSON.stringify({ spots: await getSpotCounts() }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      },
    })
  } catch (error) {
    console.error('Error getting Tummy Time spots:', error)
    return new Response(JSON.stringify({ error: 'Spots unavailable' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    })
  }
}

export const POST: APIRoute = async ({ request, url }) => {
  const data = await request.formData()
  const parentName = data.get('parentName')
  const phone = data.get('phone')
  const childName = data.get('childName')
  const birthDate = data.get('birthDate')
  const email = data.get('email')
  const hearAboutUs = data.get('hearAboutUs')
  const hearAboutUsOther = data.get('hearAboutUsOther')
  const location = data.get('location')
  const datesAttendingRaw = data.get('datesAttending')
  const datesAttending = datesAttendingRaw
    ? datesAttendingRaw.toString().split(',').map(s => s.trim()).filter(Boolean)
    : []
  const eventLocationsRaw = data.get('eventLocations')
  const eventLocations = eventLocationsRaw
    ? eventLocationsRaw.toString().split(',').map(s => s.trim()).filter(Boolean)
    : []

  const aoc = data.get('areaOfConcern')
  const consentToPic = data.get('consentToPic') === 'on'

  if (typeof email !== 'string' || !validEmail(email)) {
    return new Response(
      JSON.stringify({ success: false, error: 'Email is not valid. ' }),
      {
        status: 500,
      },
    )
  }

  if (!birthDate) {
    console.error('Birth date is required.')
    return new Response(
      JSON.stringify({
        message: 'Missing required fields',
      }),
      { status: 400 },
    )
  }

  // Validate the data - you'll probably want to do more than this
  if (!parentName || !email) {
    return new Response(
      JSON.stringify({
        message: 'Missing required fields',
      }),
      { status: 400 },
    )
  }

  const paidDates = findPaidDates(datesAttending)
  if (hasUnknownDate(datesAttending) || paidDates.length > 1) {
    return new Response(
      JSON.stringify({
        success: false,
        error: 'Those dates are not available. Please refresh the page and try again.',
      }),
      { status: 400 },
    )
  }

  const signup: TummyTimeSignup = {
    parentName: parentName.toString(),
    phone: phone?.toString() ?? '',
    email,
    childName: childName?.toString() ?? '',
    birthDate: birthDate.toString(),
    address: location?.toString() ?? '',
    areaOfConcern: aoc?.toString() ?? '',
    hearAboutUs:
      hearAboutUsOther?.toString() ?? hearAboutUsMap(hearAboutUs as string),
    consentToPic,
    datesAttending,
    eventLocations,
  }

  try {
    // A paid date is only submitted once Stripe confirms the payment (see
    // completePaidSignup), so hand back the checkout page instead.
    const [paidDate] = paidDates
    if (paidDate) {
      const checkoutUrl = await startPaidSignup(signup, paidDate, url.origin)
      if (!checkoutUrl) {
        return new Response(
          JSON.stringify({
            success: false,
            full: true,
            error: `Sorry, ${paidDate.location} just reached capacity. Please pick another date.`,
          }),
          { status: 409 },
        )
      }
      return new Response(JSON.stringify({ success: true, checkoutUrl }), {
        status: 200,
      })
    }

    await recordTummyTimeSignup(signup)
    await emailTummyTimeConfirmation(signup)

    return new Response(
      JSON.stringify({
        success: true,
      }),
      { status: 200 },
    )
  } catch (error) {
    console.error('Error submitting Tummy Time sign-up:', error)
    return new Response(
      JSON.stringify({ success: false, error: 'Sign-up failed' }),
      { status: 500 },
    )
  }
}
