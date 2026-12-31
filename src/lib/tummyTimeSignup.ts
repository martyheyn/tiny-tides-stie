import { createTummyTimeRecord } from './airtable'
import { locationDetails, locationAttachments } from './tummyTimeSchedule'
import { sendTummyTimeConfirmation } from '../utils/sendEmail'

// The sign-up form's answers. Kept JSON-serializable because paid sign-ups are
// stored in Supabase while the parent is on Stripe's checkout page.
export type TummyTimeSignup = {
  parentName: string
  phone: string
  email: string
  childName: string
  birthDate: string
  address: string
  areaOfConcern: string
  hearAboutUs: string
  consentToPic: boolean
  datesAttending: string[]
  eventLocations: string[]
}

// Saves the sign-up to Airtable and returns the new record's id.
export async function recordTummyTimeSignup(
  signup: TummyTimeSignup,
): Promise<string> {
  const record = await createTummyTimeRecord({
    'Parent Name': signup.parentName,
    'Email Address': signup.email,
    'Child First Name': signup.childName,
    'Childs DOB': signup.birthDate,
    'Tummy Time Dates': signup.datesAttending,
    Location: signup.eventLocations,
    'Phone Number': signup.phone,
    Address: signup.address,
    "Area's of Concern": signup.areaOfConcern,
    'How did you hear about Tummy Time': signup.hearAboutUs,
    'Consent to Pics': signup.consentToPic,
  })
  return record.id
}

// Best-effort: called once the sign-up is saved, so a mail failure is logged
// rather than thrown.
export async function emailTummyTimeConfirmation(
  signup: TummyTimeSignup,
): Promise<void> {
  try {
    const combinedLocationDetails = signup.eventLocations
      .map((loc) => locationDetails[loc])
      .filter(Boolean)
      .join('\n\n')
    const combinedAttachments = signup.eventLocations.flatMap(
      (loc) => locationAttachments[loc] ?? [],
    )

    await sendTummyTimeConfirmation(
      signup.email,
      signup.childName,
      signup.datesAttending.join(', '),
      signup.eventLocations.join(', '),
      combinedLocationDetails || undefined,
      combinedAttachments,
    )
  } catch (error) {
    console.error('Error sending Tummy Time confirmation email:', error)
  }
}
