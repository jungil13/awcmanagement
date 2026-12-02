<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import dayjs from 'dayjs'
import {
  Filter,
  Upload,
  FileSpreadsheet,
  Download,
  Zap,
  ExternalLink,
  Printer,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-vue-next'
import type { BillingPeriod, BulkBillingResult, Invoice, Zone } from '@/types/database'
import { listZonesWithCustomerCount } from '@/services/zonesService'
import { findOrCreateBillingPeriod, listBillingPeriods } from '@/services/billingService'
import {
  commitReadingsCsvImport,
  downloadReadingsCsvTemplate,
  downloadRejectedCsv,
  fetchAllFilteredInvoices,
  filterInvoices,
  parseAndValidateReadingsCsv,
  runBulkBilling,
  type CsvReadingPreviewRow,
} from '@/services/bulkService'
import { useAuthStore } from '@/stores/auth'
import { useSettingsStore } from '@/stores/settings'
import { useToastStore } from '@/stores/toast'
import { formatDate, formatNumber, formatPeso } from '@/utils/billing'
import StatusBadge from '@/components/ui/StatusBadge.vue'
import PaginationBar from '@/components/ui/PaginationBar.vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'

const router = useRouter()
const auth = useAuthStore()
const settings = useSettingsStore()
const toast = useToastStore()

type TabKey = 'filter' | 'import' | 'generate'
const activeTab = ref<TabKey>('filter')

const zones = ref<Zone[]>([])
const periods = ref<BillingPeriod[]>([])

// Tab 1: Filter Bills
const billFilters = reactive({
  zoneId: '',
  startDate: '',
  endDate: '',
  page: 1,
  pageSize: 10,
})
const filteredBills = ref<Invoice[]>([])
const billsTotal = ref(0)
const loadingBills = ref(false)
const consolidatedList = ref<Invoice[] | null>(null)

// Tab 2: CSV Import
const importPeriodId = ref('')
const selectedFile = ref<File | null>(null)
const validatingCsv = ref(false)
const importingCsv = ref(false)
const previewRows = ref<CsvReadingPreviewRow[]>([])
const importSummary = ref<{
  total: number
  successful: number
  failed: number
  duplicates: number
  flagged: number
  rejectedRows: CsvReadingPreviewRow[]
} | null>(null)

// Tab 3: Bulk Generate Bills
const bulkGenForm = reactive({
  zoneId: '',
  periodStart: dayjs().startOf('month').format('YYYY-MM-DD'),
  periodEnd: dayjs().endOf('month').format('YYYY-MM-DD'),
})
const bulkConfirmOpen = ref(false)
const generatingBulk = ref(false)
const bulkResult = ref<BulkBillingResult | null>(null)

async function loadBills() {
  loadingBills.value = true
  try {
    const res = await filterInvoices(billFilters)
    filteredBills.value = res.rows
    billsTotal.value = res.total
  } catch (err: unknown) {
    toast.error('Failed to load invoices', err instanceof Error ? err.message : undefined)
  } finally {
    loadingBills.value = false
  }
}

function resetBillFilters() {
  billFilters.zoneId = ''
  billFilters.startDate = ''
  billFilters.endDate = ''
  billFilters.page = 1
  loadBills()
}

async function openConsolidatedInvoices() {
  try {
    consolidatedList.value = await fetchAllFilteredInvoices({
      zoneId: billFilters.zoneId,
      startDate: billFilters.startDate,
      endDate: billFilters.endDate,
    })
  } catch (err: unknown) {
    toast.error('Failed to fetch consolidated list', err instanceof Error ? err.message : undefined)
  }
}

function openInvoiceTab(id: string) {
  window.open(router.resolve(`/invoices/${id}/soa`).href, '_blank', 'noopener')
}

function printConsolidated() {
  window.print()
}

function onFileSelected(e: Event) {
  const input = e.target as HTMLInputElement
  selectedFile.value = input.files?.[0] ?? null
  previewRows.value = []
  importSummary.value = null
}

async function handleValidateCsv() {
  if (!selectedFile.value || !importPeriodId.value) {
    toast.warning('Select a billing period and CSV file first')
    return
  }
  validatingCsv.value = true
  try {
    previewRows.value = await parseAndValidateReadingsCsv(
      selectedFile.value,
      importPeriodId.value,
      settings.billing,
    )
    toast.info('CSV Validated', `${previewRows.value.length} row(s) analyzed. Review preview below.`)
  } catch (err: unknown) {
    toast.error('CSV validation failed', err instanceof Error ? err.message : undefined)
  } finally {
    validatingCsv.value = false
  }
}

async function handleImportReadings() {
  if (!selectedFile.value || previewRows.value.length === 0) return
  importingCsv.value = true
  try {
    importSummary.value = await commitReadingsCsvImport({
      rows: previewRows.value,
      billingPeriodId: importPeriodId.value,
      fileName: selectedFile.value.name,
      userId: auth.user?.id ?? null,
    })
    toast.success(
      'CSV Import Complete',
      `Imported ${importSummary.value.successful} of ${importSummary.value.total} rows.`,
    )
  } catch (err: unknown) {
    toast.error('Import failed', err instanceof Error ? err.message : undefined)
  } finally {
    importingCsv.value = false
  }
}

async function executeBulkGeneration() {
  bulkConfirmOpen.value = false
  generatingBulk.value = true
  bulkResult.value = null
  try {
    const label = dayjs(bulkGenForm.periodStart).format('MMMM YYYY')
    const dueDate = dayjs(bulkGenForm.periodEnd).add(15, 'day').format('YYYY-MM-DD')
    const period = await findOrCreateBillingPeriod({
      label,
      period_start: bulkGenForm.periodStart,
      period_end: bulkGenForm.periodEnd,
      due_date: dueDate,
    })
    const res = await runBulkBilling({
      zoneId: bulkGenForm.zoneId || null,
      billingPeriod: period,
    })
    bulkResult.value = res
    const zoneLabel = zones.value.find((z) => z.id === bulkGenForm.zoneId)?.area_name || 'All Zones'
    toast.success(
      'Billing successfully generated!',
      `Billing Period: ${label}\nZone: ${zoneLabel}\nTotal Bills Generated: ${res.generated_count}`,
    )
    await loadBills()
  } catch (err: unknown) {
    toast.error('Bulk billing failed', err instanceof Error ? err.message : undefined)
  } finally {
    generatingBulk.value = false
  }
}

onMounted(async () => {
  try {
    const [zList, pList] = await Promise.all([listZonesWithCustomerCount(), listBillingPeriods()])
    zones.value = zList
    periods.value = pList
    if (pList.length > 0) {
      importPeriodId.value = pList[0].id
      bulkGenForm.periodStart = pList[0].period_start
      bulkGenForm.periodEnd = pList[0].period_end
    }
  } catch {
    // ignore
  }
  await loadBills()
})
</script>

<template>
  <div class="space-y-6">
    <!-- Tabs -->
    <div class="no-print border-b border-slate-200">
      <nav class="-mb-px flex flex-wrap gap-6">
        <button
          type="button"
          class="inline-flex items-center gap-2 border-b-2 py-3 text-sm font-semibold"
          :class="activeTab === 'filter' ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-500'"
          @click="activeTab = 'filter'"
        >
          <Filter class="h-4 w-4" /> Filter Bills
        </button>
        <button
          type="button"
          class="inline-flex items-center gap-2 border-b-2 py-3 text-sm font-semibold"
          :class="activeTab === 'import' ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-500'"
          @click="activeTab = 'import'"
        >
          <Upload class="h-4 w-4" /> Import Meter Readings
        </button>
        <button
          type="button"
          class="inline-flex items-center gap-2 border-b-2 py-3 text-sm font-semibold"
          :class="activeTab === 'generate' ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-500'"
          @click="activeTab = 'generate'"
        >
          <Zap class="h-4 w-4" /> Generate Bills
        </button>
      </nav>
    </div>

    <!-- TAB 1: FILTER BILLS -->
    <div v-if="activeTab === 'filter'" class="space-y-4">
      <div class="no-print rounded-xl bg-white p-4 shadow-xs ring-1 ring-slate-200">
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label class="block text-xs font-medium text-slate-600">Zone / Area</label>
            <select
              v-model="billFilters.zoneId"
              class="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            >
              <option value="">All Zones</option>
              <option v-for="z in zones" :key="z.id" :value="z.id">{{ z.area_name }}</option>
            </select>
          </div>
          <div>
            <label class="block text-xs font-medium text-slate-600">Billing Start Date</label>
            <input
              v-model="billFilters.startDate"
              type="date"
              class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label class="block text-xs font-medium text-slate-600">Billing End Date</label>
            <input
              v-model="billFilters.endDate"
              type="date"
              class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label class="block text-xs font-medium text-slate-600">Records Per Page</label>
            <select
              v-model.number="billFilters.pageSize"
              class="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
              @change="billFilters.page = 1; loadBills()"
            >
              <option :value="10">10</option>
              <option :value="25">25</option>
              <option :value="50">50</option>
              <option :value="100">100</option>
            </select>
          </div>
          <div class="flex items-end gap-2">
            <button
              type="button"
              class="flex-1 rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700"
              @click="billFilters.page = 1; loadBills()"
            >
              Apply Filters
            </button>
            <button
              type="button"
              class="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              @click="resetBillFilters"
            >
              Reset
            </button>
          </div>
        </div>
      </div>

      <div class="no-print flex items-center justify-between">
        <p class="text-xs text-slate-500">{{ billsTotal }} matching invoice(s)</p>
        <button
          type="button"
          class="inline-flex items-center gap-2 rounded-lg bg-slate-800 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-900"
          @click="openConsolidatedInvoices"
        >
          <Printer class="h-4 w-4" /> Show Invoices ({{ billsTotal }})
        </button>
      </div>

      <div class="no-print overflow-hidden rounded-xl bg-white shadow-xs ring-1 ring-slate-200">
        <div class="overflow-x-auto">
          <table class="w-full text-left text-sm">
            <thead class="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase text-slate-600">
              <tr>
                <th class="px-4 py-3">Customer</th>
                <th class="px-4 py-3">Account Number</th>
                <th class="px-4 py-3">Zone</th>
                <th class="px-4 py-3">Billing Period</th>
                <th class="px-4 py-3">Meter Reading</th>
                <th class="px-4 py-3">Consumption</th>
                <th class="px-4 py-3">Amount Due</th>
                <th class="px-4 py-3">Payment Status</th>
                <th class="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr v-if="loadingBills">
                <td colspan="9" class="px-4 py-8 text-center text-slate-400">Loading invoices...</td>
              </tr>
              <tr v-else-if="filteredBills.length === 0">
                <td colspan="9" class="px-4 py-8 text-center text-slate-400">No invoices match the applied filters.</td>
              </tr>
              <tr v-for="inv in filteredBills" :key="inv.id" class="hover:bg-slate-50/70">
                <td class="px-4 py-3 font-medium text-slate-900">{{ inv.customer_name_snapshot }}</td>
                <td class="px-4 py-3 font-mono text-xs text-slate-700">{{ inv.account_number_snapshot }}</td>
                <td class="px-4 py-3 text-slate-700">{{ inv.zone_name_snapshot }}</td>
                <td class="px-4 py-3 text-slate-700">{{ inv.billing_period?.label || '—' }}</td>
                <td class="px-4 py-3">{{ formatNumber(inv.present_reading) }} m³</td>
                <td class="px-4 py-3 font-semibold text-blue-700">{{ formatNumber(inv.consumption) }} m³</td>
                <td class="px-4 py-3 font-bold text-slate-900">{{ formatPeso(inv.total_amount_due) }}</td>
                <td class="px-4 py-3"><StatusBadge :status="inv.status" /></td>
                <td class="px-4 py-3 text-right">
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    @click="openInvoiceTab(inv.id)"
                  >
                    <ExternalLink class="h-3.5 w-3.5" /> View Invoice
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <PaginationBar
          :page="billFilters.page"
          :page-size="billFilters.pageSize"
          :total="billsTotal"
          @update:page="billFilters.page = $event; loadBills()"
          @update:page-size="billFilters.pageSize = $event; billFilters.page = 1; loadBills()"
        />
      </div>

      <!-- Consolidated Show Invoices Printable View -->
      <div v-if="consolidatedList" class="rounded-xl bg-white p-6 shadow-md ring-1 ring-slate-200">
        <div class="no-print mb-4 flex items-center justify-between border-b border-slate-200 pb-3">
          <div>
            <h3 class="text-base font-bold text-slate-900">
              Consolidated Invoice List ({{ consolidatedList.length }})
            </h3>
            <p class="text-xs text-slate-500">Print-ready consolidated listing for filtered invoices.</p>
          </div>
          <div class="flex gap-2">
            <button
              type="button"
              class="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
              @click="printConsolidated"
            >
              <Printer class="h-3.5 w-3.5" /> Print List
            </button>
            <button
              type="button"
              class="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700"
              @click="consolidatedList = null"
            >
              Close
            </button>
          </div>
        </div>
        <table class="w-full border-collapse border border-slate-300 text-xs">
          <thead class="bg-slate-100">
            <tr>
              <th class="border border-slate-300 px-2 py-1.5 text-left">Invoice #</th>
              <th class="border border-slate-300 px-2 py-1.5 text-left">Account #</th>
              <th class="border border-slate-300 px-2 py-1.5 text-left">Customer</th>
              <th class="border border-slate-300 px-2 py-1.5 text-left">Zone</th>
              <th class="border border-slate-300 px-2 py-1.5 text-left">Due Date</th>
              <th class="border border-slate-300 px-2 py-1.5 text-right">Amount Due</th>
              <th class="border border-slate-300 px-2 py-1.5 text-right">Balance</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in consolidatedList" :key="item.id">
              <td class="border border-slate-300 px-2 py-1 font-mono">{{ item.invoice_number }}</td>
              <td class="border border-slate-300 px-2 py-1 font-mono">{{ item.account_number_snapshot }}</td>
              <td class="border border-slate-300 px-2 py-1">{{ item.customer_name_snapshot }}</td>
              <td class="border border-slate-300 px-2 py-1">{{ item.zone_name_snapshot }}</td>
              <td class="border border-slate-300 px-2 py-1">{{ formatDate(item.due_date) }}</td>
              <td class="border border-slate-300 px-2 py-1 text-right">{{ formatPeso(item.total_amount_due) }}</td>
              <td class="border border-slate-300 px-2 py-1 text-right font-semibold">{{ formatPeso(item.balance_due) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- TAB 2: IMPORT METER READINGS -->
    <div v-if="activeTab === 'import'" class="space-y-5">
      <div class="rounded-xl bg-white p-6 shadow-xs ring-1 ring-slate-200">
        <div class="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h3 class="text-base font-bold text-slate-900">Import Meter Readings (CSV / Excel)</h3>
            <p class="text-xs text-slate-500">
              Columns: <code>account_number, meter_number, reading_date, billing_period_start, billing_period_end, current_reading</code>
            </p>
          </div>
          <button
            type="button"
            class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            @click="downloadReadingsCsvTemplate"
          >
            <Download class="h-4 w-4" /> Download CSV Template
          </button>
        </div>

        <div class="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label class="block text-xs font-semibold text-slate-700">Billing Period *</label>
            <select
              v-model="importPeriodId"
              class="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option v-for="p in periods" :key="p.id" :value="p.id">{{ p.label }}</option>
            </select>
          </div>
          <div class="sm:col-span-2">
            <label class="block text-xs font-semibold text-slate-700">Select CSV File *</label>
            <input
              type="file"
              accept=".csv,.xlsx,.xls"
              class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-blue-50 file:px-3 file:py-1 file:text-xs file:font-semibold file:text-blue-700"
              @change="onFileSelected"
            />
          </div>
        </div>

        <div class="mt-4 flex flex-wrap gap-3">
          <button
            type="button"
            :disabled="!selectedFile || validatingCsv"
            class="inline-flex items-center gap-2 rounded-lg bg-slate-800 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-900 disabled:opacity-50"
            @click="handleValidateCsv"
          >
            <FileSpreadsheet class="h-4 w-4" />
            {{ validatingCsv ? 'Validating...' : 'Upload and Validate' }}
          </button>
          <button
            v-if="previewRows.length > 0"
            type="button"
            :disabled="importingCsv"
            class="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            @click="handleImportReadings"
          >
            <CheckCircle2 class="h-4 w-4" />
            {{ importingCsv ? 'Importing...' : 'Import Readings' }}
          </button>
        </div>
      </div>

      <!-- Import Summary -->
      <div v-if="importSummary" class="rounded-xl bg-white p-5 shadow-xs ring-1 ring-slate-200">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h4 class="text-sm font-bold text-slate-900">Import Summary</h4>
          <button
            v-if="importSummary.rejectedRows.length > 0"
            type="button"
            class="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
            @click="downloadRejectedCsv(importSummary.rejectedRows)"
          >
            <Download class="h-3.5 w-3.5" /> Download Error Report ({{ importSummary.rejectedRows.length }})
          </button>
        </div>
        <div class="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5 text-center">
          <div class="rounded-lg bg-slate-50 p-3"><p class="text-xs text-slate-500">Total Rows</p><p class="text-lg font-bold">{{ importSummary.total }}</p></div>
          <div class="rounded-lg bg-emerald-50 p-3"><p class="text-xs text-emerald-700">Successful Imports</p><p class="text-lg font-bold text-emerald-700">{{ importSummary.successful }}</p></div>
          <div class="rounded-lg bg-red-50 p-3"><p class="text-xs text-red-700">Failed Imports</p><p class="text-lg font-bold text-red-700">{{ importSummary.failed }}</p></div>
          <div class="rounded-lg bg-amber-50 p-3"><p class="text-xs text-amber-700">Duplicate Records</p><p class="text-lg font-bold text-amber-700">{{ importSummary.duplicates }}</p></div>
          <div class="rounded-lg bg-orange-50 p-3"><p class="text-xs text-orange-700">Flagged Readings</p><p class="text-lg font-bold text-orange-700">{{ importSummary.flagged }}</p></div>
        </div>
      </div>

      <!-- Import Preview Table -->
      <div v-if="previewRows.length > 0" class="overflow-hidden rounded-xl bg-white shadow-xs ring-1 ring-slate-200">
        <div class="border-b border-slate-200 px-4 py-3 text-sm font-bold text-slate-900">
          Import Validation Preview ({{ previewRows.length }} rows)
        </div>
        <div class="overflow-x-auto max-h-96">
          <table class="w-full text-left text-xs">
            <thead class="bg-slate-50 text-slate-600">
              <tr>
                <th class="px-3 py-2">Row</th>
                <th class="px-3 py-2">Account #</th>
                <th class="px-3 py-2">Customer</th>
                <th class="px-3 py-2">Prev</th>
                <th class="px-3 py-2">Current</th>
                <th class="px-3 py-2">Consumption</th>
                <th class="px-3 py-2">Validation</th>
                <th class="px-3 py-2">Details</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr v-for="row in previewRows" :key="row.rowNumber">
                <td class="px-3 py-2 text-slate-500">{{ row.rowNumber }}</td>
                <td class="px-3 py-2 font-mono font-semibold">{{ row.accountNumber }}</td>
                <td class="px-3 py-2">{{ row.customerName }}</td>
                <td class="px-3 py-2">{{ row.previousReading }}</td>
                <td class="px-3 py-2 font-semibold">{{ row.currentReading }}</td>
                <td class="px-3 py-2 font-bold">{{ row.consumption }} m³</td>
                <td class="px-3 py-2"><StatusBadge :status="row.status === 'valid' ? 'verified' : row.status === 'invalid' ? 'rejected' : row.status" /></td>
                <td class="px-3 py-2 text-slate-600">{{ row.reason }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- TAB 3: GENERATE BILLS -->
    <div v-if="activeTab === 'generate'" class="space-y-5">
      <div class="rounded-xl bg-white p-6 shadow-xs ring-1 ring-slate-200">
        <h3 class="text-base font-bold text-slate-900">Bulk Generate Bills</h3>
        <p class="mt-1 text-xs text-slate-500">
          Generates invoices transactionally for active customers with verified readings. Missing, flagged, and already-billed accounts are safely skipped.
        </p>

        <div class="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label class="block text-xs font-semibold text-slate-700">Zone / Area</label>
            <select
              v-model="bulkGenForm.zoneId"
              class="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">All Zones</option>
              <option v-for="z in zones" :key="z.id" :value="z.id">{{ z.area_name }}</option>
            </select>
          </div>
          <div>
            <label class="block text-xs font-semibold text-slate-700">Billing Period Start</label>
            <input
              v-model="bulkGenForm.periodStart"
              type="date"
              class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label class="block text-xs font-semibold text-slate-700">Billing Period End</label>
            <input
              v-model="bulkGenForm.periodEnd"
              type="date"
              class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div class="mt-5">
          <button
            type="button"
            :disabled="generatingBulk"
            class="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            @click="bulkConfirmOpen = true"
          >
            <Zap class="h-4 w-4" />
            {{ generatingBulk ? 'Generating Invoices...' : 'Generate Bills' }}
          </button>
        </div>
      </div>

      <!-- Bulk Generation Result -->
      <div v-if="bulkResult" class="rounded-xl bg-white p-6 shadow-xs ring-1 ring-slate-200 space-y-4">
        <div class="flex items-center gap-2 text-emerald-700">
          <CheckCircle2 class="h-5 w-5" />
          <h4 class="text-base font-bold">Bulk Billing Summary</h4>
        </div>
        <div class="grid grid-cols-2 gap-3 sm:grid-cols-5 text-center">
          <div class="rounded-lg bg-emerald-50 p-3"><p class="text-xs text-emerald-700">Generated</p><p class="text-xl font-bold text-emerald-700">{{ bulkResult.generated_count }}</p></div>
          <div class="rounded-lg bg-amber-50 p-3"><p class="text-xs text-amber-700">Missing Readings</p><p class="text-xl font-bold text-amber-700">{{ bulkResult.missing_readings }}</p></div>
          <div class="rounded-lg bg-orange-50 p-3"><p class="text-xs text-orange-700">Flagged Accounts</p><p class="text-xl font-bold text-orange-700">{{ bulkResult.flagged_accounts }}</p></div>
          <div class="rounded-lg bg-slate-100 p-3"><p class="text-xs text-slate-600">Existing Bills</p><p class="text-xl font-bold text-slate-700">{{ bulkResult.existing_bills }}</p></div>
          <div class="rounded-lg bg-red-50 p-3"><p class="text-xs text-red-700">Failed Records</p><p class="text-xl font-bold text-red-700">{{ bulkResult.failed_records }}</p></div>
        </div>

        <div v-if="bulkResult.details.length > 0" class="overflow-x-auto">
          <p class="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
            <AlertTriangle class="h-3.5 w-3.5 text-amber-600" /> Skipped / Unbilled Accounts
          </p>
          <table class="w-full text-left text-xs">
            <thead class="bg-slate-50 text-slate-600">
              <tr>
                <th class="px-3 py-2">Account Number</th>
                <th class="px-3 py-2">Customer Name</th>
                <th class="px-3 py-2">Outcome</th>
                <th class="px-3 py-2">Reason</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr v-for="(d, idx) in bulkResult.details" :key="idx">
                <td class="px-3 py-2 font-mono">{{ d.account_number }}</td>
                <td class="px-3 py-2 font-medium">{{ d.customer_name }}</td>
                <td class="px-3 py-2 capitalize">{{ d.outcome.replace('_', ' ') }}</td>
                <td class="px-3 py-2 text-slate-600">{{ d.reason }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <ConfirmDialog
      :open="bulkConfirmOpen"
      title="Confirm Bulk Bill Generation"
      :message="`Generate invoices for ${zones.find((z) => z.id === bulkGenForm.zoneId)?.area_name || 'All Zones'} for period ${bulkGenForm.periodStart} to ${bulkGenForm.periodEnd}?`"
      confirm-text="Generate Bills"
      variant="primary"
      :loading="generatingBulk"
      @confirm="executeBulkGeneration"
      @cancel="bulkConfirmOpen = false"
    />
  </div>
</template>
