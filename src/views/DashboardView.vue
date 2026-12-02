<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { RouterLink } from 'vue-router'
import {
  Chart as ChartJS,
  Title,
  Tooltip,
  Legend,
  BarElement,
  LineElement,
  PointElement,
  ArcElement,
  CategoryScale,
  LinearScale,
  Filler,
} from 'chart.js'
import { Bar, Line, Doughnut } from 'vue-chartjs'
import {
  Users,
  UserCheck,
  MapPin,
  FileText,
  Wallet,
  AlertCircle,
  Clock,
  Gauge,
  RefreshCw,
} from 'lucide-vue-next'
import {
  fetchBillingPeriods,
  fetchDashboardData,
  type DashboardData,
} from '@/services/dashboardService'
import type { BillingPeriod } from '@/types/database'
import { formatDate, formatPeso, getCustomerFullName } from '@/utils/billing'
import StatusBadge from '@/components/ui/StatusBadge.vue'
import { useToastStore } from '@/stores/toast'

ChartJS.register(
  Title,
  Tooltip,
  Legend,
  BarElement,
  LineElement,
  PointElement,
  ArcElement,
  CategoryScale,
  LinearScale,
  Filler,
)

const toast = useToastStore()
const loading = ref(true)
const periods = ref<BillingPeriod[]>([])
const data = ref<DashboardData | null>(null)

const filters = reactive({
  billingPeriodId: '',
  dateFrom: '',
  dateTo: '',
})

async function loadData() {
  loading.value = true
  try {
    data.value = await fetchDashboardData(filters)
  } catch (err: unknown) {
    toast.error('Failed to load dashboard', err instanceof Error ? err.message : undefined)
  } finally {
    loading.value = false
  }
}

function resetFilters() {
  filters.billingPeriodId = ''
  filters.dateFrom = ''
  filters.dateTo = ''
  loadData()
}

const kpiCards = computed(() => {
  const k = data.value?.kpis
  return [
    { label: 'Total Customers', value: k?.totalCustomers ?? 0, icon: Users, color: 'bg-blue-50 text-blue-600' },
    { label: 'Active Customers', value: k?.activeCustomers ?? 0, icon: UserCheck, color: 'bg-emerald-50 text-emerald-600' },
    { label: 'Total Zones', value: k?.totalZones ?? 0, icon: MapPin, color: 'bg-indigo-50 text-indigo-600' },
    { label: 'Bills Generated', value: k?.totalBillsGenerated ?? 0, icon: FileText, color: 'bg-sky-50 text-sky-600' },
    { label: 'Total Collections', value: formatPeso(k?.totalCollections ?? 0), icon: Wallet, color: 'bg-emerald-50 text-emerald-700' },
    { label: 'Outstanding Balances', value: formatPeso(k?.outstandingBalances ?? 0), icon: AlertCircle, color: 'bg-red-50 text-red-600' },
    { label: 'Pending Payments', value: k?.pendingPayments ?? 0, icon: Clock, color: 'bg-amber-50 text-amber-600' },
    { label: 'Readings Submitted', value: k?.meterReadingsSubmitted ?? 0, icon: Gauge, color: 'bg-cyan-50 text-cyan-600' },
  ]
})

const monthlyCollectionChart = computed(() => ({
  labels: data.value?.monthlyCollections.labels ?? [],
  datasets: [
    {
      label: 'Confirmed Collections (₱)',
      data: data.value?.monthlyCollections.values ?? [],
      borderColor: '#2563eb',
      backgroundColor: 'rgba(37, 99, 235, 0.12)',
      fill: true,
      tension: 0.35,
    },
  ],
}))

const zoneCollectionChart = computed(() => ({
  labels: data.value?.collectionsByZone.labels ?? [],
  datasets: [
    {
      label: 'Collections by Zone (₱)',
      data: data.value?.collectionsByZone.values ?? [],
      backgroundColor: ['#2563eb', '#10b981', '#f59e0b', '#6366f1', '#06b6d4', '#ec4899'],
      borderRadius: 6,
    },
  ],
}))

const billingSummaryChart = computed(() => ({
  labels: data.value?.monthlyBillingSummary.labels ?? [],
  datasets: [
    {
      label: 'Billed Amount (₱)',
      data: data.value?.monthlyBillingSummary.billed ?? [],
      backgroundColor: '#94a3b8',
      borderRadius: 4,
    },
    {
      label: 'Collected (₱)',
      data: data.value?.monthlyBillingSummary.collected ?? [],
      backgroundColor: '#10b981',
      borderRadius: 4,
    },
  ],
}))

const paidVsUnpaidChart = computed(() => {
  const p = data.value?.paidVsUnpaid
  return {
    labels: ['Paid', 'Unpaid', 'Partially Paid', 'Overdue'],
    datasets: [
      {
        data: [p?.paid ?? 0, p?.unpaid ?? 0, p?.partial ?? 0, p?.overdue ?? 0],
        backgroundColor: ['#10b981', '#3b82f6', '#f59e0b', '#ef4444'],
      },
    ],
  }
})

const customerDistChart = computed(() => ({
  labels: data.value?.customerDistributionByZone.labels ?? [],
  datasets: [
    {
      data: data.value?.customerDistributionByZone.values ?? [],
      backgroundColor: ['#1d4ed8', '#0ea5e9', '#10b981', '#f59e0b', '#8b5cf6', '#f43f5e'],
    },
  ],
}))

const chartOptions = { responsive: true, maintainAspectRatio: false }

onMounted(async () => {
  try {
    periods.value = await fetchBillingPeriods()
  } catch {
    // handled in loadData
  }
  await loadData()
})
</script>

<template>
  <div class="space-y-6">
    <!-- Filters Bar -->
    <div class="flex flex-wrap items-end justify-between gap-4 rounded-xl bg-white p-4 shadow-xs ring-1 ring-slate-200">
      <div class="flex flex-wrap items-end gap-3">
        <div>
          <label class="block text-xs font-medium text-slate-600">Billing Period</label>
          <select
            v-model="filters.billingPeriodId"
            class="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
          >
            <option value="">All Billing Periods</option>
            <option v-for="p in periods" :key="p.id" :value="p.id">{{ p.label }}</option>
          </select>
        </div>
        <div>
          <label class="block text-xs font-medium text-slate-600">From Date</label>
          <input
            v-model="filters.dateFrom"
            type="date"
            class="mt-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
          />
        </div>
        <div>
          <label class="block text-xs font-medium text-slate-600">To Date</label>
          <input
            v-model="filters.dateTo"
            type="date"
            class="mt-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
          />
        </div>
        <button
          type="button"
          class="rounded-lg bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700"
          @click="loadData"
        >
          Apply Filter
        </button>
        <button
          type="button"
          class="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          @click="resetFilters"
        >
          Reset
        </button>
      </div>
      <button
        type="button"
        class="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-blue-600"
        @click="loadData"
      >
        <RefreshCw class="h-3.5 w-3.5" :class="loading ? 'animate-spin' : ''" />
        Refresh Live Data
      </button>
    </div>

    <!-- KPI Grid -->
    <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <div
        v-for="card in kpiCards"
        :key="card.label"
        class="flex items-center justify-between rounded-xl bg-white p-5 shadow-xs ring-1 ring-slate-200"
      >
        <div>
          <p class="text-xs font-medium uppercase tracking-wide text-slate-500">{{ card.label }}</p>
          <p class="mt-1.5 text-2xl font-bold text-slate-900">{{ card.value }}</p>
        </div>
        <div class="flex h-11 w-11 items-center justify-center rounded-xl" :class="card.color">
          <component :is="card.icon" class="h-5 w-5" />
        </div>
      </div>
    </div>

    <!-- Primary Charts -->
    <div class="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <div class="rounded-xl bg-white p-5 shadow-xs ring-1 ring-slate-200">
        <h2 class="text-sm font-semibold text-slate-900">Monthly Collection Overview</h2>
        <div class="mt-4 h-64">
          <Line :data="monthlyCollectionChart" :options="chartOptions" />
        </div>
      </div>

      <div class="rounded-xl bg-white p-5 shadow-xs ring-1 ring-slate-200">
        <h2 class="text-sm font-semibold text-slate-900">Collections by Zone</h2>
        <div class="mt-4 h-64">
          <Bar :data="zoneCollectionChart" :options="chartOptions" />
        </div>
      </div>
    </div>

    <!-- Secondary Charts -->
    <div class="grid grid-cols-1 gap-6 lg:grid-cols-3">
      <div class="rounded-xl bg-white p-5 shadow-xs ring-1 ring-slate-200 lg:col-span-1">
        <h2 class="text-sm font-semibold text-slate-900">Paid vs Unpaid Bills</h2>
        <div class="mt-4 h-60">
          <Doughnut :data="paidVsUnpaidChart" :options="chartOptions" />
        </div>
      </div>

      <div class="rounded-xl bg-white p-5 shadow-xs ring-1 ring-slate-200 lg:col-span-1">
        <h2 class="text-sm font-semibold text-slate-900">Customer Distribution by Zone</h2>
        <div class="mt-4 h-60">
          <Doughnut :data="customerDistChart" :options="chartOptions" />
        </div>
      </div>

      <div class="rounded-xl bg-white p-5 shadow-xs ring-1 ring-slate-200 lg:col-span-1">
        <h2 class="text-sm font-semibold text-slate-900">Monthly Billing Summary</h2>
        <div class="mt-4 h-60">
          <Bar :data="billingSummaryChart" :options="chartOptions" />
        </div>
      </div>
    </div>

    <!-- Operational Summaries -->
    <div class="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <!-- Recently Generated Bills -->
      <div class="rounded-xl bg-white p-5 shadow-xs ring-1 ring-slate-200">
        <div class="flex items-center justify-between">
          <h2 class="text-sm font-semibold text-slate-900">Recently Generated Bills</h2>
          <RouterLink to="/bulk-operations" class="text-xs font-medium text-blue-600 hover:underline">
            View All
          </RouterLink>
        </div>
        <div class="mt-3 overflow-x-auto">
          <table class="w-full text-left text-xs">
            <thead class="border-b border-slate-200 text-slate-500">
              <tr>
                <th class="py-2">Invoice</th>
                <th class="py-2">Customer</th>
                <th class="py-2">Amount</th>
                <th class="py-2">Status</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr v-for="inv in data?.recentBills || []" :key="inv.id">
                <td class="py-2 font-medium text-slate-800">{{ inv.invoice_number }}</td>
                <td class="py-2">
                  <RouterLink :to="`/customers/${inv.customer_id}`" class="text-blue-600 hover:underline">
                    {{ inv.customer_name_snapshot }}
                  </RouterLink>
                </td>
                <td class="py-2 font-medium">{{ formatPeso(inv.total_amount_due) }}</td>
                <td class="py-2"><StatusBadge :status="inv.status" /></td>
              </tr>
              <tr v-if="!data?.recentBills?.length">
                <td colspan="4" class="py-6 text-center text-slate-400">No bills generated yet.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- Recent Payment Transactions -->
      <div class="rounded-xl bg-white p-5 shadow-xs ring-1 ring-slate-200">
        <h2 class="text-sm font-semibold text-slate-900">Recent Payment Transactions</h2>
        <div class="mt-3 overflow-x-auto">
          <table class="w-full text-left text-xs">
            <thead class="border-b border-slate-200 text-slate-500">
              <tr>
                <th class="py-2">Date Paid</th>
                <th class="py-2">Reference</th>
                <th class="py-2">Method</th>
                <th class="py-2">Amount</th>
                <th class="py-2">Status</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr v-for="p in data?.recentPayments || []" :key="p.id">
                <td class="py-2">{{ formatDate(p.date_paid) }}</td>
                <td class="py-2 font-mono text-slate-700">{{ p.reference_number || p.receipt_number }}</td>
                <td class="py-2">{{ p.payment_method }}</td>
                <td class="py-2 font-semibold">{{ formatPeso(p.amount_paid) }}</td>
                <td class="py-2"><StatusBadge :status="p.payment_status" /></td>
              </tr>
              <tr v-if="!data?.recentPayments?.length">
                <td colspan="5" class="py-6 text-center text-slate-400">No payment transactions recorded.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- Missing Meter Readings -->
      <div class="rounded-xl bg-white p-5 shadow-xs ring-1 ring-slate-200">
        <h2 class="text-sm font-semibold text-slate-900">Customers with Missing Meter Readings</h2>
        <div class="mt-3 space-y-2">
          <div
            v-for="cust in data?.missingReadingsCustomers || []"
            :key="cust.id"
            class="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-xs"
          >
            <div>
              <RouterLink :to="`/customers/${cust.id}`" class="font-semibold text-blue-600 hover:underline">
                {{ getCustomerFullName(cust) }}
              </RouterLink>
              <p class="text-slate-500">{{ cust.account_number }} • {{ cust.zone?.area_name }}</p>
            </div>
            <RouterLink
              :to="`/customers/${cust.id}?tab=readings`"
              class="rounded-md bg-blue-50 px-2.5 py-1 font-medium text-blue-700 hover:bg-blue-100"
            >
              Add Reading
            </RouterLink>
          </div>
          <p v-if="!data?.missingReadingsCustomers?.length" class="py-6 text-center text-xs text-slate-400">
            All active customers have submitted readings for this filter.
          </p>
        </div>
      </div>

      <!-- Overdue Accounts & Upcoming Deadlines -->
      <div class="space-y-6">
        <div class="rounded-xl bg-white p-5 shadow-xs ring-1 ring-slate-200">
          <h2 class="text-sm font-semibold text-red-700">Overdue Accounts</h2>
          <div class="mt-3 space-y-2">
            <div
              v-for="inv in data?.overdueAccounts || []"
              :key="inv.id"
              class="flex items-center justify-between rounded-lg bg-red-50/60 px-3 py-2 text-xs"
            >
              <div>
                <RouterLink :to="`/customers/${inv.customer_id}`" class="font-semibold text-slate-900 hover:underline">
                  {{ inv.customer_name_snapshot }} ({{ inv.account_number_snapshot }})
                </RouterLink>
                <p class="text-red-600">Due: {{ formatDate(inv.due_date) }} • {{ inv.invoice_number }}</p>
              </div>
              <span class="font-bold text-red-700">{{ formatPeso(inv.balance_due) }}</span>
            </div>
            <p v-if="!data?.overdueAccounts?.length" class="py-4 text-center text-xs text-slate-400">
              No overdue accounts.
            </p>
          </div>
        </div>

        <div class="rounded-xl bg-white p-5 shadow-xs ring-1 ring-slate-200">
          <h2 class="text-sm font-semibold text-slate-900">Upcoming Billing Deadlines (Next 14 Days)</h2>
          <div class="mt-3 space-y-2">
            <div
              v-for="inv in data?.upcomingDeadlines || []"
              :key="inv.id"
              class="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-xs"
            >
              <div>
                <span class="font-semibold text-slate-800">{{ inv.customer_name_snapshot }}</span>
                <p class="text-slate-500">Due {{ formatDate(inv.due_date) }} • {{ inv.invoice_number }}</p>
              </div>
              <span class="font-semibold text-amber-700">{{ formatPeso(inv.balance_due) }}</span>
            </div>
            <p v-if="!data?.upcomingDeadlines?.length" class="py-4 text-center text-xs text-slate-400">
              No upcoming deadlines in the next 14 days.
            </p>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
