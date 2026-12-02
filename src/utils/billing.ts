import dayjs from 'dayjs'
import type { BillingSettings, Customer } from '@/types/database'

export function getErrorMessage(err: unknown, fallback = 'An unexpected error occurred.'): string {
  if (err instanceof Error) return err.message
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = (err as { message?: unknown }).message
    if (typeof msg === 'string' && msg.trim()) return msg
  }
  if (typeof err === 'string' && err.trim()) return err
  return fallback
}

export function formatPeso(amount: number | string | null | undefined): string {
  const num = Number(amount ?? 0)
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(num) ? num : 0)
}

export function formatNumber(value: number | string | null | undefined, decimals = 2): string {
  const num = Number(value ?? 0)
  return new Intl.NumberFormat('en-PH', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Number.isFinite(num) ? num : 0)
}

export function formatDate(date: string | null | undefined, pattern = 'MMM D, YYYY'): string {
  if (!date) return '—'
  const parsed = dayjs(date)
  return parsed.isValid() ? parsed.format(pattern) : '—'
}

export function formatShortDate(date: string | null | undefined): string {
  return formatDate(date, 'MM/DD/YYYY')
}

export function getCustomerFullName(
  c: Pick<Customer, 'first_name' | 'middle_name' | 'last_name'>,
): string {
  return [c.first_name, c.middle_name, c.last_name].filter(Boolean).join(' ').trim()
}

export interface BillCalculationInput {
  consumption: number
  ratePerUnit: number
  isSeniorCitizen: boolean
  additionalFeesTotal: number
  dueDate: string
  referenceDate?: string
  settings: Pick<
    BillingSettings,
    | 'vat_rate'
    | 'senior_discount_type'
    | 'senior_discount_value'
    | 'early_payment_discount_type'
    | 'early_payment_discount_value'
    | 'early_payment_days_before_due'
  >
}

export interface BillCalculationOutput {
  waterCharge: number
  vatAmount: number
  seniorDiscount: number
  earlyPaymentDiscount: number
  additionalFeesTotal: number
  totalAmountDue: number
}

/**
 * Pure billing calculator matching PostgreSQL generate_invoice_for_customer logic.
 * Enforces non-combining discount rules (Senior Citizen takes precedence over Early Payment).
 */
export function calculateBillBreakdown(input: BillCalculationInput): BillCalculationOutput {
  const safeConsumption = Math.max(0, Number(input.consumption || 0))
  const rate = Math.max(0, Number(input.ratePerUnit || 0))
  const waterCharge = roundCurrency(safeConsumption * rate)
  const vatAmount = roundCurrency(waterCharge * (Math.max(0, input.settings.vat_rate) / 100))

  let seniorDiscount = 0
  if (input.isSeniorCitizen && input.settings.senior_discount_value > 0) {
    seniorDiscount =
      input.settings.senior_discount_type === 'percentage'
        ? roundCurrency(waterCharge * (input.settings.senior_discount_value / 100))
        : Math.min(waterCharge, roundCurrency(input.settings.senior_discount_value))
  }

  let earlyPaymentDiscount = 0
  const evalDate = dayjs(input.referenceDate || dayjs().format('YYYY-MM-DD'))
  const earlyCutoff = dayjs(input.dueDate).subtract(
    input.settings.early_payment_days_before_due,
    'day',
  )
  // Never double-apply discounts
  if (
    seniorDiscount === 0 &&
    input.settings.early_payment_discount_value > 0 &&
    !evalDate.isAfter(earlyCutoff, 'day')
  ) {
    earlyPaymentDiscount =
      input.settings.early_payment_discount_type === 'percentage'
        ? roundCurrency(waterCharge * (input.settings.early_payment_discount_value / 100))
        : Math.min(waterCharge, roundCurrency(input.settings.early_payment_discount_value))
  }

  const additionalFeesTotal = roundCurrency(Math.max(0, input.additionalFeesTotal))
  const totalAmountDue = Math.max(
    0,
    roundCurrency(
      waterCharge + vatAmount + additionalFeesTotal - seniorDiscount - earlyPaymentDiscount,
    ),
  )

  return {
    waterCharge,
    vatAmount,
    seniorDiscount,
    earlyPaymentDiscount,
    additionalFeesTotal,
    totalAmountDue,
  }
}

export function roundCurrency(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100
}

export function evaluateReadingAnomaly(
  previousReading: number,
  currentReading: number,
  historicalConsumptions: number[],
  options: { isRollover?: boolean; highMultiplier?: number; minThreshold?: number } = {},
): {
  consumption: number
  isNegative: boolean
  isFlagged: boolean
  flagReason: string
} {
  const rawDiff = roundCurrency(currentReading - previousReading)
  if (rawDiff < 0 && !options.isRollover) {
    return {
      consumption: rawDiff,
      isNegative: true,
      isFlagged: true,
      flagReason: 'Current reading is lower than previous verified reading.',
    }
  }

  if (rawDiff < 0 && options.isRollover) {
    return {
      consumption: roundCurrency(currentReading),
      isNegative: false,
      isFlagged: true,
      flagReason: 'Meter replacement or rollover documented — requires administrator review.',
    }
  }

  const validHistory = historicalConsumptions.filter((n) => Number.isFinite(n) && n > 0)
  const multiplier = options.highMultiplier ?? 2.5
  const minThreshold = options.minThreshold ?? 50

  if (validHistory.length > 0) {
    const avg = validHistory.reduce((acc, n) => acc + n, 0) / validHistory.length
    if (rawDiff > avg * multiplier && rawDiff > minThreshold) {
      return {
        consumption: rawDiff,
        isNegative: false,
        isFlagged: true,
        flagReason: `Unusual consumption spike (${rawDiff.toFixed(2)} m³ vs avg ${avg.toFixed(2)} m³).`,
      }
    }
  }

  return {
    consumption: rawDiff,
    isNegative: false,
    isFlagged: false,
    flagReason: '',
  }
}
