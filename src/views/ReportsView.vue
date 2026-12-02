<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import dayjs from 'dayjs'
import {
  Chart as ChartJS,
  Title,
  Tooltip,
  Legend,
  BarElement,
  CategoryScale,
  LinearScale,
} from 'chart.js'
import { Bar } from 'vue-chartjs'
import { Download, FileSpreadsheet, FileText } from 'lucide-vue-next'
import {
  exportCollectionReportPdf,
  exportCollectionReportSpreadsheet,
  fetchCollectionReport,
  MONTH_NAMES,
  type CollectionReportData,
} from '@/services/reportsService'
import { useSettingsStore } from '@/stores/settings'
import { useToastStore } from '@/stores/toast'
import { formatPeso } from '@/utils/billing'

ChartJS.register(Title, Tooltip, Legend, BarElement, CategoryScale, LinearScale)

const settings = useSettingsStore()
const toast = useToastStore()

const selectedYear = ref(dayjs().year())
const selectedZoneId = ref('')
const loading = ref(true)
const report = ref<CollectionReportData | null>(null)

const zonePalette = ['#2563eb', '#10b981', '#f59e0b', '#8b5cf6', '#06b6d4', '#ec4899', '#ef4444']

const yearOptions = computed(() => {
  const cur = dayjs().year()
  return [cur + 1, cur, cur - 1, cur - 2, cur - 3, cur - 4]
})

const chartData = computed(() => {
  if (!report.value) return { labels: MONTH_NAMES, datasets: [] }
  return {
    labels: MONTH_NAMES,
    datasets: report.value.rows.map((row, idx) => ({
      label: row.zoneName,
      data: row.months,
      backgroundColor: zonePalette[idx % zonePalette.length],
      borderRadius: 4,
    })),
  }
})

const chartOptions = {
  responsive: true,
  maintainAspectRatio: false,
  plugins: {
    legend: { position: 'top' as const },
  },
  scales: {
    y: { beginAtZero: true },
  },
}

async function loadReport() {
  loading.value = true
  try {
    report.value = await fetchCollectionReport(selectedYear.value, selectedZoneId.value)
  } catch (err: unknown) {
    toast.error('Failed to load collection report', err instanceof Error ? err.message : undefined)
  } finally {
    loading.value = false
  }
}

onMounted(loadReport)
</script>

<template>
  <div class="space-y-6">
    <!-- Filters & Exports -->
    <div class="flex flex-wrap items-end justify-between gap-4 rounded-xl bg-white p-4 shadow-xs ring-1 ring-slate-200">
      <div class="flex flex-wrap items-end gap-3">
        <div>
          <label class="block text-xs font-semibold text-slate-600">Year</label>
          <select
            v-model.number="selectedYear"
            class="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            @change="loadReport"
          >
            <option v-for="y in yearOptions" :key="y" :value="y">{{ y }}</option>
          </select>
        </div>
        <div>
          <label class="block text-xs font-semibold text-slate-600">Zone Filter</label>
          <select
            v-model="selectedZoneId"
            class="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            @change="loadReport"
          >
            <option value="">All Zones</option>
            <option v-for="z in report?.zones || []" :key="z.id" :value="z.id">
              {{ z.area_name }}
            </option>
          </select>
        </div>
      </div>

      <div v-if="report" class="flex flex-wrap gap-2">
        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700"
          @click="exportCollectionReportPdf(report, settings.company)"
        >
          <FileText class="h-3.5 w-3.5" /> Export PDF
        </button>
        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
          @click="exportCollectionReportSpreadsheet(report, 'xlsx')"
        >
          <FileSpreadsheet class="h-3.5 w-3.5" /> Export Excel
        </button>
        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          @click="exportCollectionReportSpreadsheet(report, 'csv')"
        >
          <Download class="h-3.5 w-3.5" /> Export CSV
        </button>
      </div>
    </div>

    <!-- Summary KPI Cards -->
    <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <div class="rounded-xl bg-white p-5 shadow-xs ring-1 ring-slate-200">
        <p class="text-xs font-medium text-slate-500">Total Collections ({{ selectedYear }})</p>
        <p class="mt-1.5 text-2xl font-bold text-emerald-700">{{ formatPeso(report?.yearlyTotal ?? 0) }}</p>
      </div>
      <div class="rounded-xl bg-white p-5 shadow-xs ring-1 ring-slate-200">
        <p class="text-xs font-medium text-slate-500">Monthly Average</p>
        <p class="mt-1.5 text-2xl font-bold text-blue-700">
          {{ formatPeso((report?.yearlyTotal ?? 0) / 12) }}
        </p>
      </div>
      <div class="rounded-xl bg-white p-5 shadow-xs ring-1 ring-slate-200">
        <p class="text-xs font-medium text-slate-500">Confirmed Payment Transactions</p>
        <p class="mt-1.5 text-2xl font-bold text-slate-900">{{ report?.totalTransactions ?? 0 }}</p>
      </div>
      <div class="rounded-xl bg-white p-5 shadow-xs ring-1 ring-slate-200">
        <p class="text-xs font-medium text-slate-500">Outstanding Balances</p>
        <p class="mt-1.5 text-2xl font-bold text-red-600">{{ formatPeso(report?.outstandingBalances ?? 0) }}</p>
      </div>
    </div>

    <!-- Yearly Collection Chart Grouped by Zone -->
    <div class="rounded-xl bg-white p-6 shadow-xs ring-1 ring-slate-200">
      <div class="flex items-center justify-between">
        <div>
          <h2 class="text-base font-bold text-slate-900">
            {{ selectedYear }} Monthly Collections by Zone
          </h2>
          <p class="text-xs text-slate-500">Based exclusively on confirmed payment transactions.</p>
        </div>
      </div>
      <div class="mt-4 h-80">
        <Bar :data="chartData" :options="chartOptions" />
      </div>
    </div>

    <!-- Summary Table -->
    <div class="overflow-hidden rounded-xl bg-white shadow-xs ring-1 ring-slate-200">
      <div class="border-b border-slate-200 px-5 py-3.5">
        <h3 class="text-sm font-bold text-slate-900">Collection Summary Table ({{ selectedYear }})</h3>
      </div>
      <div class="overflow-x-auto">
        <table class="w-full text-left text-xs">
          <thead class="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
            <tr>
              <th class="px-3 py-3">Zone</th>
              <th v-for="m in MONTH_NAMES" :key="m" class="px-2.5 py-3 text-right">{{ m.slice(0, 3) }}</th>
              <th class="px-3 py-3 text-right font-bold text-slate-900">Annual Total</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-if="loading">
              <td colspan="14" class="px-4 py-8 text-center text-slate-400">Loading report...</td>
            </tr>
            <tr v-for="r in report?.rows || []" :key="r.zoneId" class="hover:bg-slate-50/70">
              <td class="px-3 py-2.5 font-semibold text-slate-900">{{ r.zoneName }}</td>
              <td v-for="(val, idx) in r.months" :key="idx" class="px-2.5 py-2.5 text-right text-slate-700">
                {{ formatPeso(val) }}
              </td>
              <td class="px-3 py-2.5 text-right font-bold text-emerald-700">{{ formatPeso(r.annualTotal) }}</td>
            </tr>
          </tbody>
          <tfoot v-if="report" class="border-t-2 border-slate-300 bg-slate-100 font-bold text-slate-900">
            <tr>
              <td class="px-3 py-3">GRAND TOTAL</td>
              <td v-for="(tot, idx) in report.monthlyTotals" :key="idx" class="px-2.5 py-3 text-right">
                {{ formatPeso(tot) }}
              </td>
              <td class="px-3 py-3 text-right text-emerald-800">{{ formatPeso(report.yearlyTotal) }}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  </div>
</template>
