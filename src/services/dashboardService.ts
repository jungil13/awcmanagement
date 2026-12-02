import { supabase } from '@/lib/supabase'
import type { BillingPeriod, Customer, Invoice, Payment, Zone } from '@/types/database'
import dayjs from 'dayjs'

export interface DashboardFilters {
  billingPeriodId: string
  dateFrom: string
  dateTo: string
}

export interface DashboardData {
  kpis: {
    totalCustomers: number
    activeCustomers: number
    totalZones: number
    totalBillsGenerated: number
    totalCollections: number
    outstandingBalances: number
    pendingPayments: number
    meterReadingsSubmitted: number
  }
  monthlyCollections: { labels: string[]; values: number[] }
  collectionsByZone: { labels: string[]; values: number[] }
  monthlyBillingSummary: { labels: string[]; billed: number[]; collected: number[] }
  paidVsUnpaid: { paid: number; unpaid: number; partial: number; overdue: number }
  customerDistributionByZone: { labels: string[]; values: number[] }
  recentBills: Invoice[]
  recentPayments: Payment[]
  missingReadingsCustomers: Customer[]
  upcomingDeadlines: Invoice[]
  overdueAccounts: Invoice[]
}

export async function fetchBillingPeriods(): Promise<BillingPeriod[]> {
  const { data, error } = await supabase
    .from('billing_periods')
    .select('*')
    .order('period_start', { ascending: false })
  if (error) throw error
  return (data ?? []) as BillingPeriod[]
}

export async function fetchDashboardData(filters: DashboardFilters): Promise<DashboardData> {
  const [zonesRes, customersRes, invoicesRes, paymentsRes, readingsRes] = await Promise.all([
    supabase.from('zones').select('*').eq('is_archived', false).order('area_name'),
    supabase
      .from('customers')
      .select('*, zone:zones(*)')
      .neq('status', 'archived')
      .order('last_name'),
    supabase
      .from('invoices')
      .select('*, billing_period:billing_periods(*), customer:customers(id, first_name, last_name, account_number)')
      .neq('status', 'void')
      .order('created_at', { ascending: false }),
    supabase
      .from('payments')
      .select('*, customer:customers(id, first_name, last_name, account_number, zone_id), invoice:invoices(id, invoice_number, zone_id, zone_name_snapshot)')
      .order('date_paid', { ascending: false }),
    supabase
      .from('meter_readings')
      .select('id, customer_id, billing_period_id, reading_date, status')
      .eq('is_current', true),
  ])

  if (zonesRes.error) throw zonesRes.error
  if (customersRes.error) throw customersRes.error
  if (invoicesRes.error) throw invoicesRes.error
  if (paymentsRes.error) throw paymentsRes.error
  if (readingsRes.error) throw readingsRes.error

  const zones = (zonesRes.data ?? []) as Zone[]
  const customers = (customersRes.data ?? []) as Customer[]
  const allInvoices = (invoicesRes.data ?? []) as Invoice[]
  const allPayments = (paymentsRes.data ?? []) as Payment[]
  const allReadings = readingsRes.data ?? []

  // Apply billing-period & date filters to bills, payments, and readings
  const filteredInvoices = allInvoices.filter((inv) => {
    if (filters.billingPeriodId && inv.billing_period_id !== filters.billingPeriodId) return false
    if (filters.dateFrom && inv.date_printed < filters.dateFrom) return false
    if (filters.dateTo && inv.date_printed > filters.dateTo) return false
    return true
  })

  const filteredPayments = allPayments.filter((p) => {
    if (filters.dateFrom && p.date_paid < filters.dateFrom) return false
    if (filters.dateTo && p.date_paid > filters.dateTo) return false
    if (filters.billingPeriodId) {
      const invIds = new Set(filteredInvoices.map((i) => i.id))
      if (!p.invoice_id || !invIds.has(p.invoice_id)) return false
    }
    return true
  })

  const filteredReadings = allReadings.filter((r) => {
    if (filters.billingPeriodId && r.billing_period_id !== filters.billingPeriodId) return false
    if (filters.dateFrom && r.reading_date < filters.dateFrom) return false
    if (filters.dateTo && r.reading_date > filters.dateTo) return false
    return true
  })

  const activeCustomers = customers.filter((c) => c.status === 'active')
  const confirmedPayments = filteredPayments.filter((p) => p.payment_status === 'confirmed')
  const pendingPayments = filteredPayments.filter((p) => p.payment_status === 'pending')

  const totalCollections = confirmedPayments.reduce((s, p) => s + Number(p.amount_paid), 0)
  const outstandingBalances = filteredInvoices.reduce((s, i) => s + Number(i.balance_due), 0)

  // Monthly Collection Overview & Monthly Billing Summary (last 6-12 months present in filtered data)
  const monthBuckets = new Map<string, { collected: number; billed: number }>()
  for (let i = 5; i >= 0; i--) {
    const key = dayjs().subtract(i, 'month').format('YYYY-MM')
    monthBuckets.set(key, { collected: 0, billed: 0 })
  }

  for (const p of allPayments.filter((x) => x.payment_status === 'confirmed')) {
    const key = dayjs(p.date_paid).format('YYYY-MM')
    if (!monthBuckets.has(key)) monthBuckets.set(key, { collected: 0, billed: 0 })
    monthBuckets.get(key)!.collected += Number(p.amount_paid)
  }
  for (const inv of allInvoices) {
    const key = dayjs(inv.date_printed).format('YYYY-MM')
    if (!monthBuckets.has(key)) monthBuckets.set(key, { collected: 0, billed: 0 })
    monthBuckets.get(key)!.billed += Number(inv.total_amount_due)
  }

  const sortedMonthKeys = Array.from(monthBuckets.keys()).sort().slice(-6)
  const monthLabels = sortedMonthKeys.map((k) => dayjs(`${k}-01`).format('MMM YYYY'))

  // Collections by Zone
  const zoneTotals = new Map<string, number>()
  zones.forEach((z) => zoneTotals.set(z.area_name, 0))
  for (const p of confirmedPayments) {
    const zName =
      (p.invoice as { zone_name_snapshot?: string } | undefined)?.zone_name_snapshot ||
      zones.find((z) => z.id === (p.customer as { zone_id?: string } | undefined)?.zone_id)?.area_name ||
      'Unassigned'
    zoneTotals.set(zName, (zoneTotals.get(zName) ?? 0) + Number(p.amount_paid))
  }

  // Paid vs Unpaid distribution
  const paidCount = filteredInvoices.filter((i) => i.status === 'paid').length
  const unpaidCount = filteredInvoices.filter((i) => i.status === 'unpaid').length
  const partialCount = filteredInvoices.filter((i) => i.status === 'partially_paid').length
  const overdueCount = filteredInvoices.filter(
    (i) => i.status === 'overdue' || (i.balance_due > 0 && dayjs(i.due_date).isBefore(dayjs(), 'day')),
  ).length

  // Customer Distribution by Zone
  const custDistLabels = zones.map((z) => z.area_name)
  const custDistValues = zones.map((z) => customers.filter((c) => c.zone_id === z.id).length)

  // Missing meter readings for selected period (or latest period)
  const readingCustIds = new Set(filteredReadings.map((r) => r.customer_id))
  const missingReadingsCustomers = activeCustomers
    .filter((c) => !readingCustIds.has(c.id))
    .slice(0, 8)

  const today = dayjs().format('YYYY-MM-DD')
  const next14Days = dayjs().add(14, 'day').format('YYYY-MM-DD')
  const upcomingDeadlines = allInvoices
    .filter((i) => i.balance_due > 0 && i.due_date >= today && i.due_date <= next14Days)
    .sort((a, b) => a.due_date.localeCompare(b.due_date))
    .slice(0, 6)

  const overdueAccounts = allInvoices
    .filter((i) => i.balance_due > 0 && (i.status === 'overdue' || i.due_date < today))
    .sort((a, b) => a.due_date.localeCompare(b.due_date))
    .slice(0, 8)

  return {
    kpis: {
      totalCustomers: customers.length,
      activeCustomers: activeCustomers.length,
      totalZones: zones.length,
      totalBillsGenerated: filteredInvoices.length,
      totalCollections,
      outstandingBalances,
      pendingPayments: pendingPayments.length,
      meterReadingsSubmitted: filteredReadings.length,
    },
    monthlyCollections: {
      labels: monthLabels,
      values: sortedMonthKeys.map((k) => monthBuckets.get(k)!.collected),
    },
    collectionsByZone: {
      labels: Array.from(zoneTotals.keys()),
      values: Array.from(zoneTotals.values()),
    },
    monthlyBillingSummary: {
      labels: monthLabels,
      billed: sortedMonthKeys.map((k) => monthBuckets.get(k)!.billed),
      collected: sortedMonthKeys.map((k) => monthBuckets.get(k)!.collected),
    },
    paidVsUnpaid: {
      paid: paidCount,
      unpaid: unpaidCount,
      partial: partialCount,
      overdue: overdueCount,
    },
    customerDistributionByZone: {
      labels: custDistLabels,
      values: custDistValues,
    },
    recentBills: filteredInvoices.slice(0, 6),
    recentPayments: filteredPayments.slice(0, 6),
    missingReadingsCustomers,
    upcomingDeadlines,
    overdueAccounts,
  }
}
