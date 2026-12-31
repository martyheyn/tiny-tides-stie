// Run with: node --test src/lib/tummyTimeSchedule.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  availableDates,
  findPaidDates,
  hasUnknownDate,
  locationDetails,
} from './tummyTimeSchedule.ts'

test('January 30th is paid, $10 and limited to 12', () => {
  const [date] = findPaidDates(['01/08/2027', '01/30/2027'])
  assert.equal(date.value, '01/30/2027')
  assert.equal(date.paid.capacity, 12)
  assert.equal(date.paid.priceCents, 1000)
})

test('free dates do not need payment', () => {
  assert.deepEqual(findPaidDates(['01/08/2027', '01/11/2027']), [])
})

test('dates that are not offered are rejected', () => {
  assert.equal(hasUnknownDate(['01/08/2027']), false)
  assert.equal(hasUnknownDate(['01/08/2027', '1/30/2027']), true)
})

test('every date has location details', () => {
  for (const date of availableDates) {
    assert.ok(locationDetails[date.location], date.location)
  }
})
