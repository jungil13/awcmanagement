import jsPDF from 'jspdf'
import autoTable, { type RowInput } from 'jspdf-autotable'
import type { CompanySettings, Invoice, Payment } from '@/types/database'
import { formatDate, formatShortDate } from '@/utils/billing'

export interface SoaDocumentData {
  invoice: Invoice
  previousUnpaidBills: Invoice[]
  lastPayment: Payment | null
  company: CompanySettings
  customerRemarks?: string
}

function numFmt(val: number | string | null | undefined): string {
  return Number(val ?? 0).toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

export function buildStatementOfAccountPdf(data: SoaDocumentData): jsPDF {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  const { invoice, previousUnpaidBills, lastPayment, company } = data
  const pageWidth = doc.internal.pageSize.getWidth()
  const margin = 12

  doc.setTextColor(0, 0, 0)
  doc.setDrawColor(0, 0, 0)

  // Header (3-part: Left company, Center title, Right No.)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(12)
  doc.text((company.company_name || 'ABEJO WATER CORP.').toUpperCase(), margin, 14)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.text((company.company_address || '').toUpperCase(), margin, 18.5)
  doc.text((company.company_phone || '').toUpperCase(), margin, 22.5)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(12)
  doc.text('STATEMENT OF ACCOUNT', pageWidth / 2, 18, { align: 'center' })

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.text(`No. ${invoice.invoice_number}`, pageWidth - margin, 14, { align: 'right' })

  // Customer & Payment Metadata (plain text)
  doc.setFontSize(8.5)
  doc.text(`CUSTOMER CODE: ${invoice.account_number_snapshot}`, margin, 30)
  doc.text(
    `LAST PAYMENT DATE: ${lastPayment ? formatShortDate(lastPayment.date_paid) : '—'}`,
    pageWidth - 85,
    30,
  )

  doc.text(`METER NUMBER: ${invoice.meter_number_snapshot || '—'}`, margin, 34.5)
  doc.text(
    `AMOUNT PAID: ${lastPayment ? numFmt(lastPayment.amount_paid) : '0.00'}`,
    pageWidth - 85,
    34.5,
  )

  doc.text('CUSTOMER NAME:', margin, 39)
  doc.setFont('helvetica', 'bold')
  doc.text(invoice.customer_name_snapshot.toUpperCase(), margin + 28, 39)
  doc.setFont('helvetica', 'normal')

  doc.text(`AREA: ${invoice.zone_name_snapshot.toUpperCase()}`, margin, 43.5)
  doc.text(`ADDRESS: ${invoice.address_snapshot.toUpperCase()}`, margin + 75, 43.5)

  const tableBase = {
    theme: 'grid' as const,
    margin: { left: margin, right: margin },
    styles: {
      fontSize: 8,
      cellPadding: 1.6,
      halign: 'center' as const,
      textColor: [0, 0, 0] as [number, number, number],
      fillColor: [255, 255, 255] as [number, number, number],
      lineColor: [0, 0, 0] as [number, number, number],
      lineWidth: 0.2,
    },
    headStyles: {
      fontStyle: 'normal' as const,
      halign: 'center' as const,
      textColor: [0, 0, 0] as [number, number, number],
      fillColor: [255, 255, 255] as [number, number, number],
      lineColor: [0, 0, 0] as [number, number, number],
      lineWidth: 0.2,
    },
  }

  // Build itemized current bill summary rows
  const summaryLines: Array<{ label: string; amount: string; bold?: boolean }> = [
    { label: `ADD: E-VAT (${Number(invoice.vat_rate_snapshot)}%)`, amount: numFmt(invoice.vat_amount) },
  ]
  if (Number(invoice.additional_fees_total) > 0) {
    summaryLines.push({ label: 'ADD: ADDITIONAL FEES', amount: numFmt(invoice.additional_fees_total) })
  }
  if (Number(invoice.penalty_amount) > 0) {
    summaryLines.push({ label: 'ADD: LATE PAYMENT PENALTY', amount: numFmt(invoice.penalty_amount) })
  }
  if (Number(invoice.senior_discount_amount) > 0) {
    summaryLines.push({
      label: 'LESS: SENIOR CITIZEN DISCOUNT',
      amount: `- ${numFmt(invoice.senior_discount_amount)}`,
    })
  }
  if (Number(invoice.early_payment_discount_amount) > 0) {
    summaryLines.push({
      label: 'LESS: EARLY PAYMENT DISCOUNT',
      amount: `- ${numFmt(invoice.early_payment_discount_amount)}`,
    })
  }
  if (
    Number(invoice.senior_discount_amount) === 0 &&
    Number(invoice.early_payment_discount_amount) === 0
  ) {
    summaryLines.push({ label: 'LESS: DISCOUNTS', amount: '0.00' })
  }
  if (Number(invoice.adjustments_amount) !== 0) {
    const adj = Number(invoice.adjustments_amount)
    summaryLines.push({
      label: adj > 0 ? 'ADD: ADJUSTMENTS' : 'LESS: ADJUSTMENTS',
      amount: adj > 0 ? numFmt(adj) : `- ${numFmt(Math.abs(adj))}`,
    })
  }
  if (Number(invoice.amount_paid) > 0) {
    summaryLines.push({ label: 'LESS: PAYMENTS APPLIED', amount: `- ${numFmt(invoice.amount_paid)}` })
  }
  summaryLines.push({
    label: 'TOTAL CURRENT DUE',
    amount: numFmt(invoice.balance_due),
    bold: true,
  })

  const periodDesc = `CURRENT BILL PERIOD: ${(invoice.billing_period?.label || '—').toUpperCase()}\nRate: ${numFmt(invoice.rate_per_unit_snapshot)}/m3 x ${invoice.consumption} m3 = ${numFmt(invoice.water_charge)}`

  const summaryTableRows: RowInput[] = summaryLines.map((line, idx) => {
    const labelCell = {
      content: line.label,
      colSpan: 3,
      styles: { halign: 'left' as const, fontStyle: (line.bold ? 'bold' : 'normal') as 'bold' | 'normal' },
    }
    const amtCell = {
      content: line.amount,
      styles: { fontStyle: (line.bold ? 'bold' : 'normal') as 'bold' | 'normal' },
    }
    if (idx === 0) {
      return [
        {
          content: periodDesc,
          colSpan: 4,
          rowSpan: summaryLines.length,
          styles: { halign: 'left' as const, valign: 'middle' as const, fontStyle: 'bold' as const, lineWidth: 0 },
        },
        labelCell,
        amtCell,
      ]
    }
    return [labelCell, amtCell]
  })

  // Table 1: Current Bill
  autoTable(doc, {
    ...tableBase,
    startY: 47,
    head: [
      [
        { content: 'DATE PRINTED', rowSpan: 2, styles: { valign: 'middle' } },
        { content: 'DATE DUE', rowSpan: 2, styles: { valign: 'middle' } },
        { content: 'PERIOD COVERED', colSpan: 2 },
        { content: 'READINGS', colSpan: 2 },
        { content: 'CONSUMPTION', rowSpan: 2, styles: { valign: 'middle' } },
        { content: 'BILL AMOUNT', rowSpan: 2, styles: { valign: 'middle' } },
      ],
      ['FROM', 'TO', 'PREVIOUS', 'PRESENT'],
    ],
    body: [
      [
        formatShortDate(invoice.date_printed),
        formatShortDate(invoice.due_date),
        formatShortDate(invoice.billing_period?.period_start),
        formatShortDate(invoice.billing_period?.period_end),
        String(invoice.previous_reading),
        String(invoice.present_reading),
        String(invoice.consumption),
        numFmt(invoice.water_charge),
      ],
      ...summaryTableRows,
    ],
  })

  // Table 2: Previous Unpaid Bills
  const afterFirstY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 4
  const prevUnpaidTotal = previousUnpaidBills.reduce((s, b) => s + Number(b.balance_due), 0)
  const grandTotalDue = Number(invoice.balance_due) + prevUnpaidTotal

  const unpaidRows =
    previousUnpaidBills.length > 0
      ? previousUnpaidBills.map((b) => [
          formatShortDate(b.date_printed),
          formatShortDate(b.due_date),
          formatShortDate(b.billing_period?.period_start),
          formatShortDate(b.billing_period?.period_end),
          String(b.previous_reading),
          String(b.present_reading),
          String(b.consumption),
          numFmt(b.balance_due),
        ])
      : [[' ', ' ', ' ', ' ', ' ', ' ', ' ', ' ']]

  autoTable(doc, {
    ...tableBase,
    startY: afterFirstY,
    head: [
      [
        { content: 'DATE PRINTED', rowSpan: 2, styles: { valign: 'middle' } },
        { content: 'DATE DUE', rowSpan: 2, styles: { valign: 'middle' } },
        { content: 'PERIOD COVERED', colSpan: 2 },
        { content: 'READINGS', colSpan: 2 },
        { content: 'CONSUMPTION', rowSpan: 2, styles: { valign: 'middle' } },
        { content: 'BILL AMOUNT', rowSpan: 2, styles: { valign: 'middle' } },
      ],
      ['FROM', 'TO', 'PREVIOUS', 'PRESENT'],
    ],
    body: [
      ...unpaidRows,
      [
        {
          content:
            'NOTE: * To avoid inconvenience of water service disconnection, please settle your account on or before due date.\n          * If payment has been made on or before due date, please disregard the unpaid amount indicated.',
          colSpan: 4,
          rowSpan: 2,
          styles: { halign: 'left', valign: 'top', fontSize: 7.5, lineWidth: 0 },
        },
        { content: 'TOTAL UNPAID AMOUNT', colSpan: 3, styles: { halign: 'left', fontStyle: 'bold' } },
        { content: numFmt(prevUnpaidTotal), styles: { fontStyle: 'bold' } },
      ],
      [
        {
          content: 'TOTAL AMOUNT DUE',
          colSpan: 3,
          styles: { halign: 'right', fontStyle: 'bold', lineWidth: 0, cellPadding: { top: 4, right: 3, bottom: 1, left: 1 } },
        },
        {
          content: numFmt(grandTotalDue),
          styles: { fontStyle: 'bold', lineWidth: 0, cellPadding: { top: 4, right: 1, bottom: 1, left: 1 } },
        },
      ],
    ],
  })

  // Double underline under TOTAL AMOUNT DUE value
  const endY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY
  doc.setLineWidth(0.3)
  doc.line(pageWidth - margin - 34, endY - 1.5, pageWidth - margin, endY - 1.5)
  doc.line(pageWidth - margin - 34, endY - 0.6, pageWidth - margin, endY - 0.6)

  // Bottom Remarks & Payment Channels
  const remY = endY + 10
  doc.setFontSize(8)
  doc.setFont('helvetica', 'bold')
  doc.text('REMARKS:', margin, remY)
  doc.setFont('helvetica', 'normal')
  const extraRemarks = [invoice.remarks, data.customerRemarks].filter(Boolean).join(' | ')
  doc.text(
    `Charge for Late Payment: ${numFmt(invoice.penalty_amount)}    Early Payment Discount: ${numFmt(invoice.early_payment_discount_amount)}    Senior Citizen Discount: ${numFmt(invoice.senior_discount_amount)}${extraRemarks ? '    ' + extraRemarks : ''}`,
    margin + 17,
    remY,
  )
  doc.text(`Please pay your bill directly at ${company.accepted_payment_channels}`, margin, remY + 5)

  return doc
}

export function buildPaymentReceiptPdf(
  payment: Payment,
  company: CompanySettings,
  customerName: string,
  accountNumber: string,
): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a5' })
  const pageWidth = doc.internal.pageSize.getWidth()

  doc.setTextColor(0, 0, 0)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(12)
  doc.text((company.company_name || 'ABEJO WATER CORP.').toUpperCase(), pageWidth / 2, 14, {
    align: 'center',
  })
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8)
  doc.text(company.company_address || '', pageWidth / 2, 19, { align: 'center' })
  doc.text(company.company_phone || '', pageWidth / 2, 23, { align: 'center' })

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.text('OFFICIAL PAYMENT RECEIPT', pageWidth / 2, 32, { align: 'center' })

  autoTable(doc, {
    startY: 37,
    theme: 'grid',
    styles: {
      fontSize: 8.5,
      cellPadding: 2.2,
      textColor: [0, 0, 0],
      fillColor: [255, 255, 255],
      lineColor: [0, 0, 0],
      lineWidth: 0.2,
    },
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 42 } },
    body: [
      ['Receipt Number', payment.receipt_number],
      ['Reference Number', payment.reference_number || '—'],
      ['Date Paid', formatDate(payment.date_paid)],
      ['Customer Account', accountNumber],
      ['Customer Name', customerName],
      ['Invoice Number', payment.invoice?.invoice_number || '—'],
      ['Billing Period', payment.invoice?.billing_period?.label || '—'],
      ['Payment Method', payment.payment_method],
      ['Payment Status', payment.payment_status.toUpperCase()],
      ['Amount Paid', `PHP ${numFmt(payment.amount_paid)}`],
      ['Remarks', payment.remarks || '—'],
    ],
  })

  const finalY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 12
  doc.setFontSize(8)
  doc.text(
    `Received By: ${payment.received_profile?.full_name || payment.received_profile?.email || 'Authorized Staff'}`,
    14,
    finalY,
  )
  doc.text('Thank you for your prompt payment.', pageWidth / 2, finalY + 10, { align: 'center' })

  return doc
}
