import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import type { CompanySettings, Invoice, Payment } from '@/types/database'
import { formatDate, formatShortDate } from '@/utils/billing'

export interface SoaDocumentData {
  invoice: Invoice
  previousUnpaidBills: Invoice[]
  lastPayment: Payment | null
  company: CompanySettings
  customerRemarks?: string
}

function php(val: number | string | null | undefined): string {
  const num = Number(val ?? 0)
  return `PHP ${num.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export function buildStatementOfAccountPdf(data: SoaDocumentData): jsPDF {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  const { invoice, previousUnpaidBills, lastPayment, company } = data
  const pageWidth = doc.internal.pageSize.getWidth()
  const margin = 12

  doc.setTextColor(0, 0, 0)
  doc.setDrawColor(0, 0, 0)

  // Plain Black-Text Header
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(13)
  doc.text((company.company_name || 'ABEJO WATER CORP.').toUpperCase(), pageWidth / 2, 13, {
    align: 'center',
  })

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.text(
    (company.company_address || 'GOV. CUENCO AVE., BANILAD (BESIDE WOODRIDGE SCHOOL)').toUpperCase(),
    pageWidth / 2,
    18,
    { align: 'center' },
  )
  doc.text(
    `${(company.company_phone || 'TELE NO. 412-2994').toUpperCase()}${company.company_email ? ' | ' + company.company_email : ''}`,
    pageWidth / 2,
    22.5,
    { align: 'center' },
  )

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.text('STATEMENT OF ACCOUNT', pageWidth / 2, 29, { align: 'center' })

  const tableBase = {
    theme: 'grid' as const,
    margin: { left: margin, right: margin },
    styles: {
      fontSize: 8.5,
      cellPadding: 1.8,
      textColor: [0, 0, 0] as [number, number, number],
      fillColor: [255, 255, 255] as [number, number, number],
      lineColor: [0, 0, 0] as [number, number, number],
      lineWidth: 0.2,
    },
    headStyles: {
      fontStyle: 'bold' as const,
      textColor: [0, 0, 0] as [number, number, number],
      fillColor: [255, 255, 255] as [number, number, number],
      lineColor: [0, 0, 0] as [number, number, number],
      lineWidth: 0.25,
    },
  }

  // Metadata Table
  autoTable(doc, {
    ...tableBase,
    startY: 32,
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 38 },
      1: { cellWidth: 98.5 },
      2: { fontStyle: 'bold', cellWidth: 38 },
      3: { cellWidth: 98.5 },
    },
    body: [
      ['Invoice Number', invoice.invoice_number, 'Customer Code', invoice.account_number_snapshot],
      ['Customer Name', invoice.customer_name_snapshot, 'Meter Number', invoice.meter_number_snapshot || '—'],
      ['Area / Zone', invoice.zone_name_snapshot, 'Last Payment Date', lastPayment ? formatShortDate(lastPayment.date_paid) : '—'],
      ['Address', invoice.address_snapshot, 'Amount Paid', lastPayment ? php(lastPayment.amount_paid) : '—'],
    ],
  })

  // Current Billing Table
  const afterMetaY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 4
  autoTable(doc, {
    ...tableBase,
    startY: afterMetaY,
    head: [
      [
        'Date Printed',
        'Date Due',
        'Period From',
        'Period To',
        'Previous Reading',
        'Present Reading',
        'Consumption',
        'Bill Amount',
      ],
    ],
    body: [
      [
        formatShortDate(invoice.date_printed),
        formatShortDate(invoice.due_date),
        formatShortDate(invoice.billing_period?.period_start),
        formatShortDate(invoice.billing_period?.period_end),
        `${Number(invoice.previous_reading)} m3`,
        `${Number(invoice.present_reading)} m3`,
        `${Number(invoice.consumption)} m3`,
        php(invoice.water_charge),
      ],
    ],
    columnStyles: {
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right', fontStyle: 'bold' },
    },
  })

  // Current Bill Summary Table
  const afterBillY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 4
  const currentUnpaidBalance = Number(invoice.balance_due)
  autoTable(doc, {
    ...tableBase,
    startY: afterBillY,
    head: [['CURRENT BILL SUMMARY', 'AMOUNT']],
    columnStyles: {
      0: { cellWidth: 213 },
      1: { halign: 'right', cellWidth: 60 },
    },
    body: [
      ['Current Bill (Water Charge)', php(invoice.water_charge)],
      [`VAT (${Number(invoice.vat_rate_snapshot)}%)`, php(invoice.vat_amount)],
      ['Additional Fees', php(invoice.additional_fees_total)],
      ['Late Payment Charges', php(invoice.penalty_amount)],
      ['Early Payment Discount', `- ${php(invoice.early_payment_discount_amount)}`],
      ['Senior Citizen Discount', `- ${php(invoice.senior_discount_amount)}`],
      ['Payments Applied', `- ${php(invoice.amount_paid)}`],
      [
        { content: 'TOTAL CURRENT DUE', styles: { fontStyle: 'bold' } },
        { content: php(currentUnpaidBalance), styles: { fontStyle: 'bold' } },
      ],
    ],
  })

  // Previous Unpaid Bills Table
  let nextY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 4
  const prevRows =
    previousUnpaidBills.length > 0
      ? previousUnpaidBills.map((b) => [
          b.billing_period?.label || b.invoice_number,
          php(b.total_amount_due),
          php(b.penalty_amount),
          php(b.adjustments_amount),
          php(b.balance_due),
        ])
      : [['No previous unpaid bills', '—', '—', '—', php(0)]]

  autoTable(doc, {
    ...tableBase,
    startY: nextY,
    head: [['PREVIOUS UNPAID BILLS (Period)', 'Previous Amount Due', 'Applicable Penalties', 'Adjustments', 'Total Unpaid Amount']],
    body: prevRows,
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right', fontStyle: 'bold' },
    },
  })

  // Total Amount Due Table Row
  nextY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 4
  const prevUnpaidTotal = previousUnpaidBills.reduce((s, b) => s + Number(b.balance_due), 0)
  const grandTotalDue = currentUnpaidBalance + prevUnpaidTotal

  autoTable(doc, {
    ...tableBase,
    startY: nextY,
    columnStyles: {
      0: { fontStyle: 'bold', fontSize: 10, cellWidth: 213 },
      1: { halign: 'right', fontStyle: 'bold', fontSize: 10, cellWidth: 60 },
    },
    body: [['TOTAL AMOUNT DUE:', php(grandTotalDue)]],
  })

  // Plain Black-Text Footer
  const footerY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 5
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8)
  const footerText = [
    `Payment Instructions: ${company.payment_instructions}`,
    `Accepted Payment Channels: ${company.accepted_payment_channels}`,
    `Reminders: ${company.billing_reminders}`,
    invoice.remarks ? `Invoice Remarks: ${invoice.remarks}` : '',
    data.customerRemarks ? `Customer Remarks: ${data.customerRemarks}` : '',
  ]
    .filter(Boolean)
    .join('\n')

  const lines = doc.splitTextToSize(footerText, pageWidth - margin * 2)
  doc.text(lines, margin, footerY)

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
    styles: { fontSize: 8.5, cellPadding: 2.2, textColor: [0, 0, 0], fillColor: [255, 255, 255], lineColor: [0, 0, 0], lineWidth: 0.2 },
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
      ['Amount Paid', php(payment.amount_paid)],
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
