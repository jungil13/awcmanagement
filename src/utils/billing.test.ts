import { describe, expect, it } from 'vitest'
import { calculateBillBreakdown, evaluateReadingAnomaly } from './billing'

const baseSettings = {
  vat_rate: 12,
  senior_discount_type: 'percentage' as const,
  senior_discount_value: 5,
  early_payment_discount_type: 'percentage' as const,
  early_payment_discount_value: 3,
  early_payment_days_before_due: 5,
}

describe('calculateBillBreakdown', () => {
  it('computes September 2025 example accurately (4 m³ @ ₱20 + 12% VAT = ₱89.60)', () => {
    const res = calculateBillBreakdown({
      consumption: 4,
      ratePerUnit: 20,
      isSeniorCitizen: false,
      additionalFeesTotal: 0,
      dueDate: '2025-10-15',
      referenceDate: '2025-10-12', // past early cutoff
      settings: baseSettings,
    })

    expect(res.waterCharge).toBe(80)
    expect(res.vatAmount).toBe(9.6)
    expect(res.seniorDiscount).toBe(0)
    expect(res.earlyPaymentDiscount).toBe(0)
    expect(res.totalAmountDue).toBe(89.6)
  })

  it('computes August 2025 example accurately (11 m³ @ ₱20 + 12% VAT = ₱246.40)', () => {
    const res = calculateBillBreakdown({
      consumption: 11,
      ratePerUnit: 20,
      isSeniorCitizen: false,
      additionalFeesTotal: 0,
      dueDate: '2025-09-15',
      referenceDate: '2025-09-14',
      settings: baseSettings,
    })

    expect(res.waterCharge).toBe(220)
    expect(res.vatAmount).toBe(26.4)
    expect(res.totalAmountDue).toBe(246.4)
  })

  it('never double-applies senior citizen and early payment discounts', () => {
    const res = calculateBillBreakdown({
      consumption: 10,
      ratePerUnit: 20,
      isSeniorCitizen: true,
      additionalFeesTotal: 50,
      dueDate: '2025-10-15',
      referenceDate: '2025-10-01', // eligible for early discount too
      settings: baseSettings,
    })

    expect(res.waterCharge).toBe(200)
    expect(res.vatAmount).toBe(24)
    expect(res.seniorDiscount).toBe(10) // 5% of 200
    expect(res.earlyPaymentDiscount).toBe(0) // skipped to prevent double-discount
    expect(res.totalAmountDue).toBe(264) // 200 + 24 + 50 - 10
  })
})

describe('evaluateReadingAnomaly', () => {
  it('flags negative consumption unless rollover is documented', () => {
    const neg = evaluateReadingAnomaly(50, 40, [10, 12])
    expect(neg.isNegative).toBe(true)
    expect(neg.isFlagged).toBe(true)

    const rollover = evaluateReadingAnomaly(50, 15, [10, 12], { isRollover: true })
    expect(rollover.isNegative).toBe(false)
    expect(rollover.isFlagged).toBe(true)
    expect(rollover.consumption).toBe(15)
  })

  it('flags unusual consumption spikes above multiplier and threshold', () => {
    const spike = evaluateReadingAnomaly(100, 180, [10, 12, 11], {
      highMultiplier: 2.5,
      minThreshold: 50,
    })
    expect(spike.consumption).toBe(80)
    expect(spike.isFlagged).toBe(true)
  })

  it('approves normal consumption without flagging', () => {
    const normal = evaluateReadingAnomaly(11, 15, [10, 11, 12])
    expect(normal.consumption).toBe(4)
    expect(normal.isFlagged).toBe(false)
  })
})
