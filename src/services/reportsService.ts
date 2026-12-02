import dayjs from 'dayjs'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import * as XLSX from 'xlsx'
import { supabase } from '@/lib/supabase'
import type { CompanySettings, Zone } from '@/types/database'

export interface ZoneMonthlyRow {
  zoneId: string
  zoneName: string
  months: number[] // index 0..11 for Jan..Dec
  annualTotal: number
}

export interface CollectionReportData {
  year: number
  zones: Zone[]
  rows: ZoneMonthlyRow[]
  monthlyTotals: number[]
  yearlyTotal: number
  totalTransactions: number
  outstandingBalances: number
}

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

export async function fetchCollectionReport(
  year: number,
  zoneIdFilter = '',
): Promise<CollectionReportData> {
  const startDate = `${year}-01-01`
  const endDate = `${year}-12-31`

  const [zonesRes, paymentsRes, invoicesRes] = await Promise.all([
    supabase.from('zones').select('*').eq('is_archived', false).order('area_name'),
    supabase
      .from('payments')
      .select('id, amount_paid, date_paid, payment_status, customer:customers(zone_id), invoice:invoices(zone_id)')
      .eq('payment_status', 'confirmed')
      .gte('date_paid', startDate)
      .lte('date_paid', endDate),
    supabase
      .from('invoices')
      .select('zone_id, balance_due')
      .neq('status', 'void')
      .gt('balance_due', 0),
  ])

  if (zonesRes.error) throw zonesRes.error
  if (paymentsRes.error) throw paymentsRes.error
  if (invoicesRes.error) throw invoicesRes.error

  const allZones = (zonesRes.data ?? []) as Zone[]
  const targetZones = zoneIdFilter ? allZones.filter((z) => z.id === zoneIdFilter) : allZones

  const zoneMap = new Map<string, ZoneMonthlyRow>()
  targetZones.forEach((z) => {
    zoneMap.set(z.id, {
      zoneId: z.id,
      zoneName: z.area_name,
      months: new Array(12).fill(0),
      annualTotal: 0,
    })
  })

  let totalTransactions = 0
  for (const p of paymentsRes.data ?? []) {
    const zId =
      (p.invoice as { zone_id?: string } | null)?.zone_id ||
      (p.customer as { zone_id?: string } | null)?.zone_id ||
      ''
    if (!zId || !zoneMap.has(zId)) continue

    const monthIdx = dayjs(p.date_paid).month() // 0..11
    const amt = Number(p.amount_paid)
    const row = zoneMap.get(zId)!
    row.months[monthIdx] += amt
    row.annualTotal += amt
    totalTransactions++
  }

  const rows = Array.from(zoneMap.values())
  const monthlyTotals = new Array(12).fill(0)
  let yearlyTotal = 0
  for (const r of rows) {
    r.months.forEach((m, idx) => {
      monthlyTotals[idx] += m
    })
    yearlyTotal += r.annualTotal
  }

  const outstandingBalances = (invoicesRes.data ?? [])
    .filter((inv) => !zoneIdFilter || inv.zone_id === zoneIdFilter)
    .reduce((sum, inv) => sum + Number(inv.balance_due), 0)

  return {
    year,
    zones: allZones,
    rows,
    monthlyTotals,
    yearlyTotal,
    totalTransactions,
    outstandingBalances,
  }
}

export function exportCollectionReportPdf(
  report: CollectionReportData,
  company: CompanySettings,
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(13)
  doc.text(`${company.company_name} — ${report.year} Collection Report`, 14, 15)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.text(
    `Confirmed Payments Only | Total Collections: PHP ${report.yearlyTotal.toLocaleString('en-PH', { minimumFractionDigits: 2 })} | Transactions: ${report.totalTransactions}`,
    14,
    21,
  )

  const head = [['Zone', ...MONTH_NAMES.map((m) => m.slice(0, 3)), 'Annual Total']]
  const body = report.rows.map((r) => [
    r.zoneName,
    ...r.months.map((v) => v.toFixed(2)),
    r.annualTotal.toFixed(2),
  ])
  body.push([
    'TOTAL',
    ...report.monthlyTotals.map((v) => v.toFixed(2)),
    report.yearlyTotal.toFixed(2),
  ])

  autoTable(doc, {
    startY: 26,
    head,
    body,
    styles: { fontSize: 7.5, cellPadding: 1.8 },
    headStyles: { fillColor: [15, 31, 61], textColor: 255 },
  })

  doc.save(`awc_collection_report_${report.year}.pdf`)
}

export function exportCollectionReportSpreadsheet(
  report: CollectionReportData,
  format: 'xlsx' | 'csv',
): void {
  const sheetRows = report.rows.map((r) => {
    const obj: Record<string, string | number> = { Zone: r.zoneName }
    MONTH_NAMES.forEach((m, idx) => {
      obj[m] = Number(r.months[idx].toFixed(2))
    })
    obj['Annual Total'] = Number(r.annualTotal.toFixed(2))
    return obj
  })

  const totalObj: Record<string, string | number> = { Zone: 'GRAND TOTAL' }
  MONTH_NAMES.forEach((m, idx) => {
    totalObj[m] = Number(report.monthlyTotals[idx].toFixed(2))
  })
  totalObj['Annual Total'] = Number(report.yearlyTotal.toFixed(2))
  sheetRows.push(totalObj)

  const ws = XLSX.utils.json_to_sheet(sheetRows)
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, `${report.year}_Collections`)
  XLSX.writeFile(wb, `awc_collection_report_${report.year}.${format}`)
}
