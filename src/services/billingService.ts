import { supabase } from '@/lib/supabase'
import type {
  AdditionalFee,
  BillingPeriod,
  Invoice,
  MeterReading,
  Payment,
  PaymentMethod,
} from '@/types/database'
import { evaluateReadingAnomaly } from '@/utils/billing'

export async function listBillingPeriods(): Promise<BillingPeriod[]> {
  const { data, error } = await supabase
    .from('billing_periods')
    .select('*')
    .order('period_start', { ascending: false })
  if (error) throw error
  return (data ?? []) as BillingPeriod[]
}

export async function createBillingPeriod(payload: {
  label: string
  period_start: string
  period_end: string
  due_date: string
}): Promise<BillingPeriod> {
  const { data, error } = await supabase
    .from('billing_periods')
    .insert(payload)
    .select()
    .single()
  if (error) throw error
  return data as BillingPeriod
}

export async function findOrCreateBillingPeriod(payload: {
  label: string
  period_start: string
  period_end: string
  due_date: string
}): Promise<BillingPeriod> {
  const { data: existing } = await supabase
    .from('billing_periods')
    .select('*')
    .eq('period_start', payload.period_start)
    .eq('period_end', payload.period_end)
    .maybeSingle()

  if (existing) return existing as BillingPeriod
  return createBillingPeriod(payload)
}

export async function listCustomerReadings(customerId: string): Promise<MeterReading[]> {
  const { data, error } = await supabase
    .from('meter_readings')
    .select('*, billing_period:billing_periods(*), submitted_profile:profiles!meter_readings_submitted_by_fkey(full_name, email)')
    .eq('customer_id', customerId)
    .eq('is_current', true)
    .order('reading_date', { ascending: false })
  if (error) throw error
  return (data ?? []) as MeterReading[]
}

export async function getLatestVerifiedReading(customerId: string): Promise<number> {
  const { data } = await supabase
    .from('meter_readings')
    .select('current_reading, billing_period:billing_periods(period_end)')
    .eq('customer_id', customerId)
    .eq('is_current', true)
    .eq('status', 'verified')
    .order('reading_date', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (data) return Number(data.current_reading)

  const { data: meter } = await supabase
    .from('meters')
    .select('initial_reading')
    .eq('customer_id', customerId)
    .eq('is_active', true)
    .maybeSingle()

  return meter ? Number(meter.initial_reading) : 0
}

export async function createMeterReading(params: {
  customerId: string
  meterId: string | null
  billingPeriodId: string
  readingDate: string
  currentReading: number
  isRollover: boolean
  customerStatus: string
  allowInactiveOverride: boolean
  userId: string | null
  highMultiplier: number
  minThreshold: number
}): Promise<MeterReading> {
  if (params.customerStatus !== 'active' && !params.allowInactiveOverride) {
    throw new Error('Meter readings cannot be recorded for inactive accounts without administrator authorization.')
  }

  // Duplicate check
  const { data: dup } = await supabase
    .from('meter_readings')
    .select('id')
    .eq('customer_id', params.customerId)
    .eq('billing_period_id', params.billingPeriodId)
    .eq('is_current', true)
    .maybeSingle()

  if (dup) {
    throw new Error('A meter reading already exists for this customer and billing period.')
  }

  const prevReading = await getLatestVerifiedReading(params.customerId)
  const { data: historyRows } = await supabase
    .from('meter_readings')
    .select('consumption')
    .eq('customer_id', params.customerId)
    .eq('is_current', true)
    .eq('status', 'verified')
    .limit(6)

  const history = (historyRows ?? []).map((r) => Number(r.consumption))
  const evalResult = evaluateReadingAnomaly(prevReading, params.currentReading, history, {
    isRollover: params.isRollover,
    highMultiplier: params.highMultiplier,
    minThreshold: params.minThreshold,
  })

  if (evalResult.isNegative) {
    throw new Error(
      `Current reading (${params.currentReading} m³) is less than previous verified reading (${prevReading} m³). Document a meter replacement or rollover if applicable.`,
    )
  }

  const status = evalResult.isFlagged ? 'flagged' : 'verified'
  const { data, error } = await supabase
    .from('meter_readings')
    .insert({
      customer_id: params.customerId,
      meter_id: params.meterId,
      billing_period_id: params.billingPeriodId,
      reading_date: params.readingDate,
      previous_reading: prevReading,
      current_reading: params.currentReading,
      consumption: evalResult.consumption,
      is_rollover_or_replacement: params.isRollover,
      is_flagged: evalResult.isFlagged,
      flag_reason: evalResult.flagReason,
      status,
      submitted_by: params.userId,
      submitted_at: new Date().toISOString(),
      verified_by: status === 'verified' ? params.userId : null,
      verified_at: status === 'verified' ? new Date().toISOString() : null,
      is_current: true,
    })
    .select('*, billing_period:billing_periods(*)')
    .single()

  if (error) throw error

  if (evalResult.isFlagged) {
    await supabase.from('notifications').insert({
      title: 'Flagged Meter Reading',
      message: evalResult.flagReason,
      severity: 'warning',
      category: 'meter_reading',
      entity_type: 'meter_readings',
      entity_id: data.id,
    })
  }

  return data as MeterReading
}

export async function correctMeterReading(params: {
  readingId: string
  newCurrentReading: number
  readingDate: string
  correctionNote: string
  isRollover: boolean
}): Promise<MeterReading> {
  const { data, error } = await supabase.rpc('correct_meter_reading', {
    p_reading_id: params.readingId,
    p_new_current_reading: params.newCurrentReading,
    p_reading_date: params.readingDate,
    p_correction_note: params.correctionNote,
    p_is_rollover: params.isRollover,
  })
  if (error) throw error
  return data as MeterReading
}

export async function verifyFlaggedReading(readingId: string, userId: string): Promise<void> {
  const { error } = await supabase
    .from('meter_readings')
    .update({
      status: 'verified',
      is_flagged: false,
      verified_by: userId,
      verified_at: new Date().toISOString(),
    })
    .eq('id', readingId)
  if (error) throw error
}

export async function deleteMeterReading(readingId: string): Promise<void> {
  const { count } = await supabase
    .from('invoices')
    .select('id', { count: 'exact', head: true })
    .eq('meter_reading_id', readingId)
    .neq('status', 'void')

  if ((count ?? 0) > 0) {
    throw new Error('Cannot delete a meter reading that has already been billed.')
  }

  const { error } = await supabase.from('meter_readings').delete().eq('id', readingId)
  if (error) throw error
}

export async function listCustomerInvoices(customerId: string): Promise<Invoice[]> {
  const { data, error } = await supabase
    .from('invoices')
    .select('*, billing_period:billing_periods(*), items:invoice_items(*)')
    .eq('customer_id', customerId)
    .neq('status', 'void')
    .order('due_date', { ascending: false })
  if (error) throw error
  return (data ?? []) as Invoice[]
}

export async function generateInvoiceForCustomer(params: {
  customerId: string
  billingPeriodId: string
  dueDate?: string
  remarks?: string
}): Promise<Invoice> {
  const { data, error } = await supabase.rpc('generate_invoice_for_customer', {
    p_customer_id: params.customerId,
    p_billing_period_id: params.billingPeriodId,
    p_due_date: params.dueDate || null,
    p_remarks: params.remarks || '',
  })
  if (error) throw error
  return data as Invoice
}

export async function listAdditionalFees(customerId: string): Promise<AdditionalFee[]> {
  const { data, error } = await supabase
    .from('additional_fees')
    .select('*, billing_period:billing_periods(*)')
    .eq('customer_id', customerId)
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data ?? []) as AdditionalFee[]
}

export async function saveAdditionalFee(payload: {
  id?: string
  customer_id: string
  billing_period_id: string
  description: string
  amount: number
  status: 'pending' | 'applied' | 'waived'
  created_by?: string | null
}): Promise<void> {
  if (payload.id) {
    const { error } = await supabase
      .from('additional_fees')
      .update({
        description: payload.description.trim(),
        amount: payload.amount,
        status: payload.status,
      })
      .eq('id', payload.id)
    if (error) throw error
  } else {
    const { error } = await supabase.from('additional_fees').insert({
      customer_id: payload.customer_id,
      billing_period_id: payload.billing_period_id,
      description: payload.description.trim(),
      amount: payload.amount,
      status: payload.status,
      created_by: payload.created_by ?? null,
    })
    if (error) throw error
  }
}

export async function deleteAdditionalFee(id: string): Promise<void> {
  const { error } = await supabase.from('additional_fees').delete().eq('id', id)
  if (error) throw error
}

export async function listCustomerPayments(customerId: string): Promise<Payment[]> {
  const { data, error } = await supabase
    .from('payments')
    .select(
      '*, invoice:invoices(*, billing_period:billing_periods(*)), received_profile:profiles!payments_received_by_fkey(full_name, email), verified_profile:profiles!payments_verified_by_fkey(full_name, email)',
    )
    .eq('customer_id', customerId)
    .order('date_paid', { ascending: false })
  if (error) throw error
  return (data ?? []) as Payment[]
}

export async function recordPayment(params: {
  customerId: string
  invoiceId: string
  amountPaid: number
  paymentMethod: PaymentMethod
  referenceNumber: string
  datePaid: string
  remarks: string
  confirmImmediately: boolean
}): Promise<Payment> {
  const { data, error } = await supabase.rpc('record_payment', {
    p_customer_id: params.customerId,
    p_invoice_id: params.invoiceId,
    p_amount_paid: params.amountPaid,
    p_payment_method: params.paymentMethod,
    p_reference_number: params.referenceNumber,
    p_date_paid: params.datePaid,
    p_remarks: params.remarks,
    p_confirm_immediately: params.confirmImmediately,
  })
  if (error) throw error
  return data as Payment
}

export async function verifyPaymentStatus(
  paymentId: string,
  status: 'confirmed' | 'rejected' | 'void',
): Promise<Payment> {
  const { data, error } = await supabase.rpc('verify_payment_status', {
    p_payment_id: paymentId,
    p_new_status: status,
  })
  if (error) throw error
  return data as Payment
}
