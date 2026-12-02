import * as XLSX from 'xlsx'
import dayjs from 'dayjs'
import { supabase } from '@/lib/supabase'
import type {
  BillingPeriod,
  BillingSettings,
  BulkBillingResult,
  Customer,
  Invoice,
  Meter,
} from '@/types/database'
import { evaluateReadingAnomaly } from '@/utils/billing'

export interface BulkBillFilter {
  zoneId: string
  startDate: string
  endDate: string
  page: number
  pageSize: number
}

export async function filterInvoices(
  filter: BulkBillFilter,
): Promise<{ rows: Invoice[]; total: number }> {
  let query = supabase
    .from('invoices')
    .select('*, billing_period:billing_periods(*)', { count: 'exact' })
    .neq('status', 'void')

  if (filter.zoneId) {
    query = query.eq('zone_id', filter.zoneId)
  }
  if (filter.startDate) {
    query = query.gte('date_printed', filter.startDate)
  }
  if (filter.endDate) {
    query = query.lte('date_printed', filter.endDate)
  }

  const from = (filter.page - 1) * filter.pageSize
  const to = from + filter.pageSize - 1

  const { data, count, error } = await query
    .order('created_at', { ascending: false })
    .range(from, to)

  if (error) throw error
  return { rows: (data ?? []) as Invoice[], total: count ?? 0 }
}

export async function fetchAllFilteredInvoices(filter: Omit<BulkBillFilter, 'page' | 'pageSize'>): Promise<Invoice[]> {
  let query = supabase
    .from('invoices')
    .select('*, billing_period:billing_periods(*)')
    .neq('status', 'void')

  if (filter.zoneId) query = query.eq('zone_id', filter.zoneId)
  if (filter.startDate) query = query.gte('date_printed', filter.startDate)
  if (filter.endDate) query = query.lte('date_printed', filter.endDate)

  const { data, error } = await query.order('account_number_snapshot', { ascending: true })
  if (error) throw error
  return (data ?? []) as Invoice[]
}

export interface CsvReadingPreviewRow {
  rowNumber: number
  accountNumber: string
  meterNumber: string
  readingDate: string
  billingPeriodStart: string
  billingPeriodEnd: string
  currentReading: number
  previousReading: number
  consumption: number
  customerId: string | null
  meterId: string | null
  customerName: string
  status: 'valid' | 'flagged' | 'duplicate' | 'invalid'
  reason: string
}

export function downloadReadingsCsvTemplate(): void {
  const headers = [
    'account_number',
    'meter_number',
    'reading_date',
    'billing_period_start',
    'billing_period_end',
    'current_reading',
  ]
  const sample = [
    'AWC-GL-0001',
    'MTR-GL-1001',
    dayjs().format('YYYY-MM-DD'),
    dayjs().startOf('month').format('YYYY-MM-DD'),
    dayjs().endOf('month').format('YYYY-MM-DD'),
    '20',
  ]
  const csvContent = `${headers.join(',')}\n${sample.join(',')}\n`
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'awc_meter_readings_template.csv'
  link.click()
  URL.revokeObjectURL(url)
}

export async function parseAndValidateReadingsCsv(
  file: File,
  billingPeriodId: string,
  billingSettings: BillingSettings,
): Promise<CsvReadingPreviewRow[]> {
  const buffer = await file.arrayBuffer()
  const workbook = XLSX.read(buffer, { type: 'array' })
  const sheet = workbook.Sheets[workbook.SheetNames[0]]
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' })

  const [customersRes, existingReadingsRes, historyRes] = await Promise.all([
    supabase.from('customers').select('*, meters(*)').neq('status', 'archived'),
    supabase
      .from('meter_readings')
      .select('customer_id')
      .eq('billing_period_id', billingPeriodId)
      .eq('is_current', true),
    supabase
      .from('meter_readings')
      .select('customer_id, current_reading, consumption, status, reading_date')
      .eq('is_current', true)
      .eq('status', 'verified')
      .order('reading_date', { ascending: false }),
  ])

  if (customersRes.error) throw customersRes.error
  if (existingReadingsRes.error) throw existingReadingsRes.error
  if (historyRes.error) throw historyRes.error

  const customers = (customersRes.data ?? []) as Array<Customer & { meters?: Meter[] }>
  const byAccount = new Map<string, Customer & { meters?: Meter[] }>()
  customers.forEach((c) => byAccount.set(c.account_number.trim().toUpperCase(), c))

  const existingPeriodCustomers = new Set(
    (existingReadingsRes.data ?? []).map((r) => r.customer_id as string),
  )

  const latestReadingMap = new Map<string, number>()
  const historyMap = new Map<string, number[]>()
  for (const h of historyRes.data ?? []) {
    const cid = h.customer_id as string
    if (!latestReadingMap.has(cid)) {
      latestReadingMap.set(cid, Number(h.current_reading))
    }
    const list = historyMap.get(cid) ?? []
    list.push(Number(h.consumption))
    historyMap.set(cid, list)
  }

  const seenAccountsInCsv = new Set<string>()
  const preview: CsvReadingPreviewRow[] = []

  rawRows.forEach((row, index) => {
    const rowNumber = index + 2
    const acc = String(row.account_number ?? '').trim()
    const meter = String(row.meter_number ?? '').trim()
    const readingDate = String(row.reading_date ?? '').trim()
    const periodStart = String(row.billing_period_start ?? '').trim()
    const periodEnd = String(row.billing_period_end ?? '').trim()
    const currVal = Number(row.current_reading)

    if (!acc || !readingDate || Number.isNaN(currVal) || currVal < 0) {
      preview.push({
        rowNumber,
        accountNumber: acc || '—',
        meterNumber: meter || '—',
        readingDate,
        billingPeriodStart: periodStart,
        billingPeriodEnd: periodEnd,
        currentReading: Number.isNaN(currVal) ? 0 : currVal,
        previousReading: 0,
        consumption: 0,
        customerId: null,
        meterId: null,
        customerName: '—',
        status: 'invalid',
        reason: 'Missing account_number, reading_date, or valid non-negative current_reading.',
      })
      return
    }

    const cust = byAccount.get(acc.toUpperCase())
    if (!cust) {
      preview.push({
        rowNumber,
        accountNumber: acc,
        meterNumber: meter,
        readingDate,
        billingPeriodStart: periodStart,
        billingPeriodEnd: periodEnd,
        currentReading: currVal,
        previousReading: 0,
        consumption: 0,
        customerId: null,
        meterId: null,
        customerName: 'Not Found',
        status: 'invalid',
        reason: `Customer account "${acc}" does not exist.`,
      })
      return
    }

    if (cust.status !== 'active') {
      preview.push({
        rowNumber,
        accountNumber: acc,
        meterNumber: meter,
        readingDate,
        billingPeriodStart: periodStart,
        billingPeriodEnd: periodEnd,
        currentReading: currVal,
        previousReading: 0,
        consumption: 0,
        customerId: cust.id,
        meterId: null,
        customerName: `${cust.first_name} ${cust.last_name}`,
        status: 'invalid',
        reason: `Customer account is ${cust.status}.`,
      })
      return
    }

    const activeMeter = cust.meters?.find((m) => m.is_active) ?? null
    if (meter && activeMeter && activeMeter.meter_number.toUpperCase() !== meter.toUpperCase()) {
      preview.push({
        rowNumber,
        accountNumber: acc,
        meterNumber: meter,
        readingDate,
        billingPeriodStart: periodStart,
        billingPeriodEnd: periodEnd,
        currentReading: currVal,
        previousReading: 0,
        consumption: 0,
        customerId: cust.id,
        meterId: activeMeter.id,
        customerName: `${cust.first_name} ${cust.last_name}`,
        status: 'invalid',
        reason: `Meter number mismatch (expected ${activeMeter.meter_number}).`,
      })
      return
    }

    if (existingPeriodCustomers.has(cust.id) || seenAccountsInCsv.has(cust.id)) {
      preview.push({
        rowNumber,
        accountNumber: acc,
        meterNumber: meter || activeMeter?.meter_number || '',
        readingDate,
        billingPeriodStart: periodStart,
        billingPeriodEnd: periodEnd,
        currentReading: currVal,
        previousReading: 0,
        consumption: 0,
        customerId: cust.id,
        meterId: activeMeter?.id ?? null,
        customerName: `${cust.first_name} ${cust.last_name}`,
        status: 'duplicate',
        reason: seenAccountsInCsv.has(cust.id)
          ? 'Duplicate account row inside CSV file.'
          : 'Reading already exists in database for this billing period.',
      })
      return
    }
    seenAccountsInCsv.add(cust.id)

    const prevReading = latestReadingMap.get(cust.id) ?? Number(activeMeter?.initial_reading ?? 0)
    const evalRes = evaluateReadingAnomaly(prevReading, currVal, historyMap.get(cust.id) ?? [], {
      highMultiplier: billingSettings.anomaly_high_multiplier,
      minThreshold: billingSettings.anomaly_min_threshold,
    })

    if (evalRes.isNegative) {
      preview.push({
        rowNumber,
        accountNumber: acc,
        meterNumber: meter || activeMeter?.meter_number || '',
        readingDate,
        billingPeriodStart: periodStart,
        billingPeriodEnd: periodEnd,
        currentReading: currVal,
        previousReading: prevReading,
        consumption: evalRes.consumption,
        customerId: cust.id,
        meterId: activeMeter?.id ?? null,
        customerName: `${cust.first_name} ${cust.last_name}`,
        status: 'invalid',
        reason: evalRes.flagReason,
      })
      return
    }

    preview.push({
      rowNumber,
      accountNumber: acc,
      meterNumber: meter || activeMeter?.meter_number || '',
      readingDate,
      billingPeriodStart: periodStart,
      billingPeriodEnd: periodEnd,
      currentReading: currVal,
      previousReading: prevReading,
      consumption: evalRes.consumption,
      customerId: cust.id,
      meterId: activeMeter?.id ?? null,
      customerName: `${cust.first_name} ${cust.last_name}`,
      status: evalRes.isFlagged ? 'flagged' : 'valid',
      reason: evalRes.isFlagged ? evalRes.flagReason : 'Ready to import',
    })
  })

  return preview
}

export async function commitReadingsCsvImport(params: {
  rows: CsvReadingPreviewRow[]
  billingPeriodId: string
  fileName: string
  userId: string | null
}): Promise<{
  total: number
  successful: number
  failed: number
  duplicates: number
  flagged: number
  rejectedRows: CsvReadingPreviewRow[]
}> {
  const importable = params.rows.filter((r) => r.status === 'valid' || r.status === 'flagged')
  const duplicates = params.rows.filter((r) => r.status === 'duplicate')
  const invalids = params.rows.filter((r) => r.status === 'invalid')

  let successful = 0
  let flagged = 0
  const rejectedRows: CsvReadingPreviewRow[] = [...duplicates, ...invalids]

  for (const row of importable) {
    const isFlagged = row.status === 'flagged'
    const { error } = await supabase.from('meter_readings').insert({
      customer_id: row.customerId,
      meter_id: row.meterId,
      billing_period_id: params.billingPeriodId,
      reading_date: row.readingDate,
      previous_reading: row.previousReading,
      current_reading: row.currentReading,
      consumption: row.consumption,
      is_flagged: isFlagged,
      flag_reason: isFlagged ? row.reason : '',
      status: isFlagged ? 'flagged' : 'verified',
      submitted_by: params.userId,
      submitted_at: new Date().toISOString(),
      verified_by: isFlagged ? null : params.userId,
      verified_at: isFlagged ? null : new Date().toISOString(),
      is_current: true,
    })

    if (error) {
      rejectedRows.push({ ...row, status: 'invalid', reason: error.message })
    } else {
      successful++
      if (isFlagged) flagged++
    }
  }

  const failed = rejectedRows.length - duplicates.length

  await supabase.from('csv_import_logs').insert({
    billing_period_id: params.billingPeriodId,
    file_name: params.fileName,
    total_rows: params.rows.length,
    successful_rows: successful,
    failed_rows: failed,
    duplicate_rows: duplicates.length,
    flagged_rows: flagged,
    error_report: rejectedRows.map((r) => ({
      row: r.rowNumber,
      account_number: r.accountNumber,
      status: r.status,
      reason: r.reason,
    })),
    imported_by: params.userId,
  })

  return {
    total: params.rows.length,
    successful,
    failed,
    duplicates: duplicates.length,
    flagged,
    rejectedRows,
  }
}

export function downloadRejectedCsv(rows: CsvReadingPreviewRow[]): void {
  const ws = XLSX.utils.json_to_sheet(
    rows.map((r) => ({
      row_number: r.rowNumber,
      account_number: r.accountNumber,
      meter_number: r.meterNumber,
      reading_date: r.readingDate,
      current_reading: r.currentReading,
      outcome: r.status,
      error_reason: r.reason,
    })),
  )
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Rejected_Rows')
  XLSX.writeFile(wb, `awc_csv_import_errors_${dayjs().format('YYYYMMDD_HHmm')}.csv`)
}

export async function runBulkBilling(params: {
  zoneId: string | null
  billingPeriod: BillingPeriod
}): Promise<BulkBillingResult> {
  const { data, error } = await supabase.rpc('bulk_generate_invoices', {
    p_zone_id: params.zoneId || null,
    p_billing_period_id: params.billingPeriod.id,
    p_due_date: params.billingPeriod.due_date,
  })
  if (error) throw error
  return data as BulkBillingResult
}
