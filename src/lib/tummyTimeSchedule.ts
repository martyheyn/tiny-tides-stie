export type TummyTimeDate = {
  label: string
  value: string
  location: string
  time: string
  // Set only for dates that must be paid for and have limited spots.
  paid?: {
    capacity: number
    priceCents: number
    stripeProductId: string
  }
}

export type PaidTummyTimeDate = TummyTimeDate & {
  paid: NonNullable<TummyTimeDate['paid']>
}

// sessionStorage key for the form's answers while the parent is on Stripe.
export const TUMMY_TIME_DRAFT_KEY = 'tummy_time_draft'

// Single source of truth for which dates are offered and which location hosts each one.
// Consumed by both the sign-up form (to render checkboxes
// and derive the locations a family selects) and the reminder cron (to know
// which location's directions and session time to include, independent of
// what a given Airtable record has stored). `label` is what the form shows and
// `time` is what the reminder email shows, so keep the two in sync.
export const availableDates: TummyTimeDate[] = [
  { label: 'January 08, 2027 (Friday) Aveley Farms Coffee in Timmonium, 10:00–10:45am', value: '01/08/2027', location: 'Aveley Farms Coffee', time: '10:00–10:45am' },
  { label: 'January 11, 2027 (Monday) Adees Coffee in Fells Point, 10:00–10:45am', value: '01/11/2027', location: 'Adees Coffee', time: '10:00–10:45am' },
  { label: 'January 16, 2027 (Saturday) Severna Park Library, 12:00–12:45pm', value: '01/16/2027', location: 'Severna Park Library', time: '12:00–12:45pm' },
  { label: 'January 30, 2027 (Saturday) Our House (limited spots, paid $10), 10:00–10:45am', value: '01/30/2027', location: 'Our House', time: '10:00–10:45am',
    paid: { capacity: 12, priceCents: 1000, stripeProductId: 'prod_VuJb26E4BVpk4G' } },
]

// The paid dates among the submitted date values.
export function findPaidDates(values: string[]): PaidTummyTimeDate[] {
  return availableDates.filter(
    (date): date is PaidTummyTimeDate =>
      date.paid !== undefined && values.includes(date.value),
  )
}

export function hasUnknownDate(values: string[]): boolean {
  return values.some(
    (value) => !availableDates.some((date) => date.value === value),
  )
}

// Parking/meeting directions, keyed by location name. Used in both the
// sign-up confirmation email and the day-of reminder email.
// Keys must match a `location` in availableDates exactly, and can't contain
// commas (the sign-up form submits locations as a comma-separated list).
export const locationDetails: Record<string, string> = {
  Patterson: `Patterson Park Tummy Time directions:

The entrance to our meeting spot is across from the top of the stairs at Eastern Ave and S Port St. Look for the green sign with the "friends of Patterson Park" logo on it. The sign is along the wide path that goes around the playground with the castle structure, on the side of the park along Eastern Ave. To the left of the sign, there is a corner of the fence — go up the path next to the fence. Follow the path until you see an open gate on your right that leads to a concrete path. You'll be able to see us from there! We'll have a large beige/pattern mat on the ground.

Pin for exact location: https://maps.app.goo.gl/iS4vY8BrdaBozEN48?g_st=ic`,
  'Aveley Farms Coffee': `Aveley Farms Coffee (Timmonium) Tummy Time details:

Address: 9490 Deereco Rd, Timmonium, MD 21093
Cost: FREE`,
  'Adees Coffee': `Adees Coffee (Fells Point) Tummy Time details:

Address: 1625 Fleet Street, Baltimore, MD
Cost: FREE`,
  'Severna Park Library': `Severna Park Library Tummy Time details:

Address: 45 W McKinsey Rd, Severna Park, MD 21146
Cost: FREE`,
  'Our House': `Our House Tummy Time details:

Address: 1920 Greenmount Ave, Suite 101, Baltimore, MD 21218
Cost: $10.00 (limited spots)`,
}

// Email attachments (parking maps, entrance photos, etc.), keyed by location
// name. Files live under public/tummy-time/<location-slug>/ in this repo and
// are referenced by their production URL, since these are sent from
// serverless functions that can't read repo files directly at runtime.
export const locationAttachments: Record<
  string,
  { filename: string; path: string }[]
> = {
  Patterson: [
    { filename: 'patterson_park_1.png', path: 'https://www.tinytidestherapy.com/tummy-time/patterson/patterson_park_tummy_time_1.jpeg' },
    { filename: 'patterson_park_2.png', path: 'https://www.tinytidestherapy.com/tummy-time/patterson/patterson_park_tummy_time_2.jpeg' },
    { filename: 'patterson_park_3.png', path: 'https://www.tinytidestherapy.com/tummy-time/patterson/patterson_park_tummy_time_3.jpeg' },
  ],
}
