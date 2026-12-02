<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { Download, Printer, FileText } from 'lucide-vue-next'
import { supabase } from '@/lib/supabase'
import { useSettingsStore } from '@/stores/settings'
import type { Invoice, Payment } from '@/types/database'
import { buildStatementOfAccountPdf } from '@/utils/soaPdf'
import { formatPeso, formatShortDate } from '@/utils/billing'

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
    <div class="no-print mx-auto mb-5 flex max-w-[297mm] flex-wrap items-center justify-between gap-3 rounded-xl bg-white p-4 shadow-sm">
      <div>
        <h1 class="text-sm font-bold text-slate-900">Statement of Account Preview</h1>
        <p class="text-xs text-slate-500">Landscape A4 Bond Paper • Plain Black & White Tables</p>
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

    <!-- Landscape A4 Plain Black-and-White Bond Paper Layout -->
    <div
      v-else-if="invoice"
      class="soa-paper mx-auto max-w-[297mm] bg-white p-8 text-black shadow-md print:max-w-none print:p-0 print:shadow-none"
    >
      <!-- Plain Text Header -->
      <div class="pb-3 text-center text-black">
        <h2 class="text-lg font-bold uppercase">{{ settings.company.company_name }}</h2>
        <p class="text-xs uppercase">{{ settings.company.company_address }}</p>
        <p class="text-xs">
          {{ settings.company.company_phone }}
          <span v-if="settings.company.company_email"> | {{ settings.company.company_email }}</span>
        </p>
        <h3 class="mt-2 text-sm font-bold uppercase tracking-wider">STATEMENT OF ACCOUNT</h3>
      </div>

      <!-- Account & Invoice Metadata Table -->
      <table class="w-full border-collapse border border-black text-xs text-black">
        <tbody>
          <tr>
            <td class="w-40 border border-black px-2.5 py-1 font-bold">Invoice Number</td>
            <td class="border border-black px-2.5 py-1">{{ invoice.invoice_number }}</td>
            <td class="w-40 border border-black px-2.5 py-1 font-bold">Customer Code</td>
            <td class="border border-black px-2.5 py-1">{{ invoice.account_number_snapshot }}</td>
          </tr>
          <tr>
            <td class="border border-black px-2.5 py-1 font-bold">Customer Name</td>
            <td class="border border-black px-2.5 py-1">{{ invoice.customer_name_snapshot }}</td>
            <td class="border border-black px-2.5 py-1 font-bold">Meter Number</td>
            <td class="border border-black px-2.5 py-1">{{ invoice.meter_number_snapshot || '—' }}</td>
          </tr>
          <tr>
            <td class="border border-black px-2.5 py-1 font-bold">Area / Zone</td>
            <td class="border border-black px-2.5 py-1">{{ invoice.zone_name_snapshot }}</td>
            <td class="border border-black px-2.5 py-1 font-bold">Last Payment Date</td>
            <td class="border border-black px-2.5 py-1">{{ lastPayment ? formatShortDate(lastPayment.date_paid) : '—' }}</td>
          </tr>
          <tr>
            <td class="border border-black px-2.5 py-1 font-bold">Address</td>
            <td class="border border-black px-2.5 py-1">{{ invoice.address_snapshot }}</td>
            <td class="border border-black px-2.5 py-1 font-bold">Amount Paid</td>
            <td class="border border-black px-2.5 py-1">{{ lastPayment ? formatPeso(lastPayment.amount_paid) : '—' }}</td>
          </tr>
        </tbody>
      </table>

      <!-- Billing Table -->
      <table class="mt-3 w-full border-collapse border border-black text-xs text-black">
        <thead>
          <tr>
            <th class="border border-black px-2 py-1 text-center font-bold">Date Printed</th>
            <th class="border border-black px-2 py-1 text-center font-bold">Date Due</th>
            <th class="border border-black px-2 py-1 text-center font-bold">Period From</th>
            <th class="border border-black px-2 py-1 text-center font-bold">Period To</th>
            <th class="border border-black px-2 py-1 text-right font-bold">Previous Reading</th>
            <th class="border border-black px-2 py-1 text-right font-bold">Present Reading</th>
            <th class="border border-black px-2 py-1 text-right font-bold">Consumption</th>
            <th class="border border-black px-2 py-1 text-right font-bold">Bill Amount</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="border border-black px-2 py-1 text-center">{{ formatShortDate(invoice.date_printed) }}</td>
            <td class="border border-black px-2 py-1 text-center">{{ formatShortDate(invoice.due_date) }}</td>
            <td class="border border-black px-2 py-1 text-center">{{ formatShortDate(invoice.billing_period?.period_start) }}</td>
            <td class="border border-black px-2 py-1 text-center">{{ formatShortDate(invoice.billing_period?.period_end) }}</td>
            <td class="border border-black px-2 py-1 text-right">{{ invoice.previous_reading }} m³</td>
            <td class="border border-black px-2 py-1 text-right">{{ invoice.present_reading }} m³</td>
            <td class="border border-black px-2 py-1 text-right">{{ invoice.consumption }} m³</td>
            <td class="border border-black px-2 py-1 text-right font-bold">{{ formatPeso(invoice.water_charge) }}</td>
          </tr>
        </tbody>
      </table>

      <!-- Current Bill Summary -->
      <table class="mt-3 w-full border-collapse border border-black text-xs text-black">
        <thead>
          <tr>
            <th class="border border-black px-2.5 py-1 text-left font-bold">CURRENT BILL SUMMARY</th>
            <th class="w-48 border border-black px-2.5 py-1 text-right font-bold">AMOUNT</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="border border-black px-2.5 py-1">Current Bill (Water Charge)</td>
            <td class="border border-black px-2.5 py-1 text-right">{{ formatPeso(invoice.water_charge) }}</td>
          </tr>
          <tr>
            <td class="border border-black px-2.5 py-1">VAT ({{ invoice.vat_rate_snapshot }}%)</td>
            <td class="border border-black px-2.5 py-1 text-right">{{ formatPeso(invoice.vat_amount) }}</td>
          </tr>
          <tr>
            <td class="border border-black px-2.5 py-1">Additional Fees</td>
            <td class="border border-black px-2.5 py-1 text-right">{{ formatPeso(invoice.additional_fees_total) }}</td>
          </tr>
          <tr>
            <td class="border border-black px-2.5 py-1">Late Payment Charges</td>
            <td class="border border-black px-2.5 py-1 text-right">{{ formatPeso(invoice.penalty_amount) }}</td>
          </tr>
          <tr>
            <td class="border border-black px-2.5 py-1">Early Payment Discount</td>
            <td class="border border-black px-2.5 py-1 text-right">- {{ formatPeso(invoice.early_payment_discount_amount) }}</td>
          </tr>
          <tr>
            <td class="border border-black px-2.5 py-1">Senior Citizen Discount</td>
            <td class="border border-black px-2.5 py-1 text-right">- {{ formatPeso(invoice.senior_discount_amount) }}</td>
          </tr>
          <tr v-if="invoice.amount_paid > 0">
            <td class="border border-black px-2.5 py-1">Payments Applied to Current Bill</td>
            <td class="border border-black px-2.5 py-1 text-right">- {{ formatPeso(invoice.amount_paid) }}</td>
          </tr>
          <tr>
            <td class="border border-black px-2.5 py-1 font-bold">TOTAL CURRENT DUE</td>
            <td class="border border-black px-2.5 py-1 text-right font-bold">{{ formatPeso(invoice.balance_due) }}</td>
          </tr>
        </tbody>
      </table>

      <!-- Previous Unpaid Bills -->
      <table class="mt-3 w-full border-collapse border border-black text-xs text-black">
        <thead>
          <tr>
            <th class="border border-black px-2.5 py-1 text-left font-bold">PREVIOUS UNPAID BILLS (Billing Period)</th>
            <th class="border border-black px-2.5 py-1 text-right font-bold">Previous Amount Due</th>
            <th class="border border-black px-2.5 py-1 text-right font-bold">Applicable Penalties</th>
            <th class="border border-black px-2.5 py-1 text-right font-bold">Adjustments</th>
            <th class="border border-black px-2.5 py-1 text-right font-bold">Total Unpaid Amount</th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="previousUnpaidBills.length === 0">
            <td colspan="5" class="border border-black px-2.5 py-1 text-center">No previous unpaid bills</td>
          </tr>
          <tr v-for="b in previousUnpaidBills" :key="b.id">
            <td class="border border-black px-2.5 py-1">{{ b.billing_period?.label || b.invoice_number }}</td>
            <td class="border border-black px-2.5 py-1 text-right">{{ formatPeso(b.total_amount_due) }}</td>
            <td class="border border-black px-2.5 py-1 text-right">{{ formatPeso(b.penalty_amount) }}</td>
            <td class="border border-black px-2.5 py-1 text-right">{{ formatPeso(b.adjustments_amount) }}</td>
            <td class="border border-black px-2.5 py-1 text-right font-bold">{{ formatPeso(b.balance_due) }}</td>
          </tr>
        </tbody>
      </table>

      <!-- Total Amount Due -->
      <table class="mt-3 w-full border-collapse border border-black text-sm text-black">
        <tbody>
          <tr>
            <td class="border border-black px-3 py-1.5 font-bold">TOTAL AMOUNT DUE:</td>
            <td class="w-48 border border-black px-3 py-1.5 text-right font-bold">{{ formatPeso(grandTotalDue) }}</td>
          </tr>
        </tbody>
      </table>

      <!-- Plain Text Footer -->
      <div class="mt-3 space-y-1 text-[11px] text-black">
        <p><span class="font-bold">Payment Instructions:</span> {{ settings.company.payment_instructions }}</p>
        <p><span class="font-bold">Accepted Payment Channels:</span> {{ settings.company.accepted_payment_channels }}</p>
        <p><span class="font-bold">Reminders:</span> {{ settings.company.billing_reminders }}</p>
        <p v-if="invoice.remarks"><span class="font-bold">Invoice Remarks:</span> {{ invoice.remarks }}</p>
        <p v-if="customerRemarks"><span class="font-bold">Customer Remarks:</span> {{ customerRemarks }}</p>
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
