<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { Download, Printer, FileText } from 'lucide-vue-next'
import { supabase } from '@/lib/supabase'
import { useSettingsStore } from '@/stores/settings'
import type { Invoice, Payment } from '@/types/database'
import { buildStatementOfAccountPdf } from '@/utils/soaPdf'
import { formatShortDate } from '@/utils/billing'

const route = useRoute()
const settings = useSettingsStore()

const loading = ref(true)
const errorMsg = ref('')
const invoice = ref<Invoice | null>(null)
const previousUnpaidBills = ref<Invoice[]>([])
const lastPayment = ref<Payment | null>(null)
const customerRemarks = ref('')

const prevUnpaidTotal = computed(() =>
  previousUnpaidBills.value.reduce((s, b) => s + Number(b.balance_due), 0),
)
const grandTotalDue = computed(
  () => Number(invoice.value?.balance_due ?? 0) + prevUnpaidTotal.value,
)

interface SummaryLine {
  label: string
  amount: string
  bold?: boolean
}

const currentSummaryLines = computed<SummaryLine[]>(() => {
  const inv = invoice.value
  if (!inv) return []
  const lines: SummaryLine[] = [
    {
      label: `ADD: E-VAT (${Number(inv.vat_rate_snapshot)}%)`,
      amount: numFmt(inv.vat_amount),
    },
  ]
  if (Number(inv.additional_fees_total) > 0) {
    lines.push({
      label: 'ADD: ADDITIONAL FEES',
      amount: numFmt(inv.additional_fees_total),
    })
  }
  if (Number(inv.penalty_amount) > 0) {
    lines.push({
      label: 'ADD: LATE PAYMENT PENALTY',
      amount: numFmt(inv.penalty_amount),
    })
  }
  if (Number(inv.senior_discount_amount) > 0) {
    lines.push({
      label: 'LESS: SENIOR CITIZEN DISCOUNT',
      amount: `- ${numFmt(inv.senior_discount_amount)}`,
    })
  }
  if (Number(inv.early_payment_discount_amount) > 0) {
    lines.push({
      label: 'LESS: EARLY PAYMENT DISCOUNT',
      amount: `- ${numFmt(inv.early_payment_discount_amount)}`,
    })
  }
  if (
    Number(inv.senior_discount_amount) === 0 &&
    Number(inv.early_payment_discount_amount) === 0
  ) {
    lines.push({
      label: 'LESS: DISCOUNTS',
      amount: '0.00',
    })
  }
  if (Number(inv.adjustments_amount) !== 0) {
    const adj = Number(inv.adjustments_amount)
    lines.push({
      label: adj > 0 ? 'ADD: ADJUSTMENTS' : 'LESS: ADJUSTMENTS',
      amount: adj > 0 ? numFmt(adj) : `- ${numFmt(Math.abs(adj))}`,
    })
  }
  if (Number(inv.amount_paid) > 0) {
    lines.push({
      label: 'LESS: PAYMENTS APPLIED',
      amount: `- ${numFmt(inv.amount_paid)}`,
    })
  }
  lines.push({
    label: 'TOTAL CURRENT DUE',
    amount: numFmt(inv.balance_due),
    bold: true,
  })
  return lines
})

function numFmt(val: number | string | null | undefined): string {
  return Number(val ?? 0).toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

async function loadSoa() {
  loading.value = true
  errorMsg.value = ''
  try {
    await settings.fetchAll()
    const id = String(route.params.id)

    const { data: invData, error: invErr } = await supabase
      .from('invoices')
      .select('*, billing_period:billing_periods(*), customer:customers(notes)')
      .eq('id', id)
      .single()

    if (invErr) throw invErr
    invoice.value = invData as Invoice
    customerRemarks.value = (invData.customer as { notes?: string } | null)?.notes || ''

    const { data: unpaidData } = await supabase
      .from('invoices')
      .select('*, billing_period:billing_periods(*)')
      .eq('customer_id', invData.customer_id)
      .neq('id', invData.id)
      .neq('status', 'void')
      .gt('balance_due', 0)
      .order('due_date', { ascending: true })

    previousUnpaidBills.value = (unpaidData ?? []) as Invoice[]

    const { data: payData } = await supabase
      .from('payments')
      .select('*')
      .eq('customer_id', invData.customer_id)
      .eq('payment_status', 'confirmed')
      .order('date_paid', { ascending: false })
      .limit(1)
      .maybeSingle()

    lastPayment.value = (payData as Payment) || null
  } catch (err: unknown) {
    errorMsg.value = err instanceof Error ? err.message : 'Unable to load Statement of Account.'
  } finally {
    loading.value = false
  }
}

function generatePdfInstance() {
  if (!invoice.value) return null
  return buildStatementOfAccountPdf({
    invoice: invoice.value,
    previousUnpaidBills: previousUnpaidBills.value,
    lastPayment: lastPayment.value,
    company: settings.company,
    customerRemarks: customerRemarks.value,
  })
}

function downloadPdf() {
  const doc = generatePdfInstance()
  if (!doc || !invoice.value) return
  doc.save(`SOA-${invoice.value.invoice_number}.pdf`)
}

function openPdfTab() {
  const doc = generatePdfInstance()
  if (!doc) return
  const blobUrl = doc.output('bloburl')
  window.open(blobUrl, '_blank')
}

function printPage() {
  window.print()
}

onMounted(loadSoa)
</script>

<template>
  <div class="min-h-screen bg-slate-200 py-6 px-4 print:bg-white print:p-0">
    <!-- Action Toolbar -->
    <div class="no-print mx-auto mb-4 flex max-w-[297mm] flex-wrap items-center justify-between gap-3 rounded-xl bg-white p-3.5 shadow-sm">
      <div>
        <h1 class="text-sm font-bold text-slate-900">Statement of Account Preview</h1>
        <p class="text-xs text-slate-500">Landscape A4 Bond Paper • Classic AWC Format</p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          :disabled="!invoice"
          class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          @click="openPdfTab"
        >
          <FileText class="h-3.5 w-3.5" /> Open Raw PDF
        </button>
        <button
          type="button"
          :disabled="!invoice"
          class="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
          @click="downloadPdf"
        >
          <Download class="h-3.5 w-3.5" /> Download PDF
        </button>
        <button
          type="button"
          :disabled="!invoice"
          class="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-900"
          @click="printPage"
        >
          <Printer class="h-3.5 w-3.5" /> Print
        </button>
      </div>
    </div>

    <div v-if="loading" class="mx-auto max-w-[297mm] bg-white p-12 text-center text-sm text-black">
      Loading Statement of Account...
    </div>
    <div v-else-if="errorMsg" class="mx-auto max-w-[297mm] bg-white p-8 text-center text-sm text-black">
      {{ errorMsg }}
    </div>

    <!-- Landscape A4 Compact Plain Black-and-White Statement of Account -->
    <div
      v-else-if="invoice"
      class="mx-auto max-w-[297mm] bg-white p-8 text-black shadow-md print:max-w-none print:p-0 print:shadow-none"
    >
      <!-- Top Header -->
      <div class="grid grid-cols-3 items-start text-black">
        <div class="text-left leading-snug">
          <p class="text-base font-bold uppercase">{{ settings.company.company_name }}</p>
          <p class="text-[11px] uppercase">{{ settings.company.company_address }}</p>
          <p class="text-[11px] uppercase">{{ settings.company.company_phone }}</p>
        </div>
        <div class="pt-2 text-center">
          <h2 class="text-base font-bold uppercase tracking-wide">STATEMENT OF ACCOUNT</h2>
        </div>
        <div class="text-right text-xs">
          <span>No. {{ invoice.invoice_number }}</span>
        </div>
      </div>

      <!-- Customer & Payment Metadata (plain text) -->
      <div class="mt-4 grid grid-cols-12 gap-y-1 text-xs text-black">
        <div class="col-span-8">
          <span class="uppercase">CUSTOMER CODE:</span> {{ invoice.account_number_snapshot }}
        </div>
        <div class="col-span-4">
          <span class="uppercase">LAST PAYMENT DATE:</span> {{ lastPayment ? formatShortDate(lastPayment.date_paid) : '—' }}
        </div>

        <div class="col-span-8">
          <span class="uppercase">METER NUMBER:</span> {{ invoice.meter_number_snapshot || '—' }}
        </div>
        <div class="col-span-4">
          <span class="uppercase">AMOUNT PAID:</span> {{ lastPayment ? numFmt(lastPayment.amount_paid) : '0.00' }}
        </div>

        <div class="col-span-12">
          <span class="uppercase">CUSTOMER NAME:</span> <span class="font-bold uppercase">{{ invoice.customer_name_snapshot }}</span>
        </div>

        <div class="col-span-4">
          <span class="uppercase">AREA:</span> <span class="uppercase">{{ invoice.zone_name_snapshot }}</span>
        </div>
        <div class="col-span-8">
          <span class="uppercase">ADDRESS:</span> <span class="uppercase">{{ invoice.address_snapshot }}</span>
        </div>
      </div>

      <!-- Current Billing Table -->
      <table class="mt-3 w-full border-collapse text-xs text-black">
        <thead>
          <tr>
            <th rowspan="2" class="border border-black px-2 py-1 text-center font-normal">DATE PRINTED</th>
            <th rowspan="2" class="border border-black px-2 py-1 text-center font-normal">DATE DUE</th>
            <th colspan="2" class="border border-black px-2 py-1 text-center font-normal">PERIOD COVERED</th>
            <th colspan="2" class="border border-black px-2 py-1 text-center font-normal">READINGS</th>
            <th rowspan="2" class="border border-black px-2 py-1 text-center font-normal">CONSUMPTION</th>
            <th rowspan="2" class="border border-black px-2 py-1 text-center font-normal">BILL AMOUNT</th>
          </tr>
          <tr>
            <th class="border border-black px-2 py-1 text-center font-normal">FROM</th>
            <th class="border border-black px-2 py-1 text-center font-normal">TO</th>
            <th class="border border-black px-2 py-1 text-center font-normal">PREVIOUS</th>
            <th class="border border-black px-2 py-1 text-center font-normal">PRESENT</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="border border-black px-2 py-1.5 text-center">{{ formatShortDate(invoice.date_printed) }}</td>
            <td class="border border-black px-2 py-1.5 text-center">{{ formatShortDate(invoice.due_date) }}</td>
            <td class="border border-black px-2 py-1.5 text-center">{{ formatShortDate(invoice.billing_period?.period_start) }}</td>
            <td class="border border-black px-2 py-1.5 text-center">{{ formatShortDate(invoice.billing_period?.period_end) }}</td>
            <td class="border border-black px-2 py-1.5 text-center">{{ invoice.previous_reading }}</td>
            <td class="border border-black px-2 py-1.5 text-center">{{ invoice.present_reading }}</td>
            <td class="border border-black px-2 py-1.5 text-center">{{ invoice.consumption }}</td>
            <td class="border border-black px-2 py-1.5 text-center">{{ numFmt(invoice.water_charge) }}</td>
          </tr>

          <!-- Accurate Itemized Summary Rows aligned right -->
          <tr v-for="(line, idx) in currentSummaryLines" :key="line.label">
            <td
              v-if="idx === 0"
              colspan="4"
              :rowspan="currentSummaryLines.length"
              class="px-2 py-2 align-middle font-bold uppercase"
            >
              CURRENT BILL PERIOD: {{ invoice.billing_period?.label || '—' }}
              <div class="mt-1 text-[11px] font-normal">
                Rate: {{ numFmt(invoice.rate_per_unit_snapshot) }}/m³ × {{ invoice.consumption }} m³ = {{ numFmt(invoice.water_charge) }}
              </div>
            </td>
            <td
              colspan="3"
              class="border border-black px-2.5 py-1 text-left"
              :class="line.bold ? 'font-bold' : ''"
            >
              {{ line.label }}
            </td>
            <td
              class="border border-black px-2.5 py-1 text-center"
              :class="line.bold ? 'font-bold' : ''"
            >
              {{ line.amount }}
            </td>
          </tr>
        </tbody>
      </table>

      <!-- Previous Unpaid Bills Table -->
      <table class="mt-3 w-full border-collapse text-xs text-black">
        <thead>
          <tr>
            <th rowspan="2" class="border border-black px-2 py-1 text-center font-normal">DATE PRINTED</th>
            <th rowspan="2" class="border border-black px-2 py-1 text-center font-normal">DATE DUE</th>
            <th colspan="2" class="border border-black px-2 py-1 text-center font-normal">PERIOD COVERED</th>
            <th colspan="2" class="border border-black px-2 py-1 text-center font-normal">READINGS</th>
            <th rowspan="2" class="border border-black px-2 py-1 text-center font-normal">CONSUMPTION</th>
            <th rowspan="2" class="border border-black px-2 py-1 text-center font-normal">BILL AMOUNT</th>
          </tr>
          <tr>
            <th class="border border-black px-2 py-1 text-center font-normal">FROM</th>
            <th class="border border-black px-2 py-1 text-center font-normal">TO</th>
            <th class="border border-black px-2 py-1 text-center font-normal">PREVIOUS</th>
            <th class="border border-black px-2 py-1 text-center font-normal">PRESENT</th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="previousUnpaidBills.length === 0">
            <td class="border border-black px-2 py-2.5">&nbsp;</td>
            <td class="border border-black px-2 py-2.5">&nbsp;</td>
            <td class="border border-black px-2 py-2.5">&nbsp;</td>
            <td class="border border-black px-2 py-2.5">&nbsp;</td>
            <td class="border border-black px-2 py-2.5">&nbsp;</td>
            <td class="border border-black px-2 py-2.5">&nbsp;</td>
            <td class="border border-black px-2 py-2.5">&nbsp;</td>
            <td class="border border-black px-2 py-2.5">&nbsp;</td>
          </tr>
          <tr v-for="b in previousUnpaidBills" :key="b.id">
            <td class="border border-black px-2 py-1 text-center">{{ formatShortDate(b.date_printed) }}</td>
            <td class="border border-black px-2 py-1 text-center">{{ formatShortDate(b.due_date) }}</td>
            <td class="border border-black px-2 py-1 text-center">{{ formatShortDate(b.billing_period?.period_start) }}</td>
            <td class="border border-black px-2 py-1 text-center">{{ formatShortDate(b.billing_period?.period_end) }}</td>
            <td class="border border-black px-2 py-1 text-center">{{ b.previous_reading }}</td>
            <td class="border border-black px-2 py-1 text-center">{{ b.present_reading }}</td>
            <td class="border border-black px-2 py-1 text-center">{{ b.consumption }}</td>
            <td class="border border-black px-2 py-1 text-center">{{ numFmt(b.balance_due) }}</td>
          </tr>

          <!-- Note + Total Unpaid Amount -->
          <tr>
            <td colspan="4" rowspan="2" class="px-1 py-2 align-top text-[11px] leading-snug">
              <p><span class="font-bold">NOTE:</span> * To avoid inconvenience of water service disconnection, please settle your account on or before due date.</p>
              <p class="pl-9">* If payment has been made on or before due date, please disregard the unpaid amount indicated.</p>
            </td>
            <td colspan="3" class="border border-black px-2.5 py-1 text-left font-bold">TOTAL UNPAID AMOUNT</td>
            <td class="border border-black px-2.5 py-1 text-center font-bold">{{ numFmt(prevUnpaidTotal) }}</td>
          </tr>
          <tr>
            <td colspan="3" class="px-2.5 pt-4 pb-1 text-right font-bold">TOTAL AMOUNT DUE</td>
            <td class="px-2.5 pt-4 pb-1 text-center font-bold">
              <div class="border-b-4 border-double border-black pb-0.5">{{ numFmt(grandTotalDue) }}</div>
            </td>
          </tr>
        </tbody>
      </table>

      <!-- Bottom Remarks & Payment Channels -->
      <div class="mt-6 space-y-1.5 text-[11px] text-black">
        <p>
          <span class="font-bold">REMARKS:</span>
          Charge for Late Payment: {{ numFmt(invoice.penalty_amount) }}
          &nbsp;&nbsp;&nbsp;&nbsp;
          Early Payment Discount: {{ numFmt(invoice.early_payment_discount_amount) }}
          &nbsp;&nbsp;&nbsp;&nbsp;
          Senior Citizen Discount: {{ numFmt(invoice.senior_discount_amount) }}
          <span v-if="invoice.remarks || customerRemarks">
            &nbsp;&nbsp;&nbsp;&nbsp; {{ [invoice.remarks, customerRemarks].filter(Boolean).join(' • ') }}
          </span>
        </p>
        <p>
          Please pay your bill directly at {{ settings.company.accepted_payment_channels }}
        </p>
      </div>
    </div>
  </div>
</template>

<style scoped>
@media print {
  @page {
    size: A4 landscape;
    margin: 10mm;
  }
}
</style>
