<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeft, Pencil, Gauge, FileText, CreditCard, LayoutGrid } from 'lucide-vue-next'
import type { Customer, Invoice, MeterReading, Payment, Zone } from '@/types/database'
import { getCustomerById } from '@/services/customersService'
import { listZonesWithCustomerCount } from '@/services/zonesService'
import {
  listCustomerInvoices,
  listCustomerPayments,
  listCustomerReadings,
} from '@/services/billingService'
import { formatDate, formatNumber, formatPeso, getCustomerFullName } from '@/utils/billing'
import { useToastStore } from '@/stores/toast'
import StatusBadge from '@/components/ui/StatusBadge.vue'
import CustomerFormModal from '@/components/customers/CustomerFormModal.vue'
import CustomerReadingsTab from '@/components/customers/CustomerReadingsTab.vue'
import CustomerBillsTab from '@/components/customers/CustomerBillsTab.vue'
import CustomerPaymentsTab from '@/components/customers/CustomerPaymentsTab.vue'

const route = useRoute()
const router = useRouter()
const toast = useToastStore()

const customer = ref<Customer | null>(null)
const zones = ref<Zone[]>([])
const readings = ref<MeterReading[]>([])
const invoices = ref<Invoice[]>([])
const payments = ref<Payment[]>([])
const loading = ref(true)
const editOpen = ref(false)

type TabKey = 'overview' | 'readings' | 'bills' | 'payments'
const activeTab = ref<TabKey>('overview')

const tabs: Array<{ key: TabKey; label: string; icon: unknown }> = [
  { key: 'overview', label: 'Overview', icon: LayoutGrid },
  { key: 'readings', label: 'Meter Readings', icon: Gauge },
  { key: 'bills', label: 'Bills / Billing Records', icon: FileText },
  { key: 'payments', label: 'Payments', icon: CreditCard },
]

const outstandingBalance = computed(() =>
  invoices.value.reduce((sum, inv) => sum + Number(inv.balance_due), 0),
)

const totalConfirmedPaid = computed(() =>
  payments.value
    .filter((p) => p.payment_status === 'confirmed')
    .reduce((sum, p) => sum + Number(p.amount_paid), 0),
)

function selectTab(tab: TabKey) {
  activeTab.value = tab
  router.replace({ query: { ...route.query, tab } })
}

async function loadCustomer() {
  loading.value = true
  try {
    const id = String(route.params.id)
    const [cust, zList, rList, invList, payList] = await Promise.all([
      getCustomerById(id),
      listZonesWithCustomerCount(),
      listCustomerReadings(id),
      listCustomerInvoices(id),
      listCustomerPayments(id),
    ])
    customer.value = cust
    zones.value = zList
    readings.value = rList
    invoices.value = invList
    payments.value = payList
  } catch (err: unknown) {
    toast.error('Failed to load customer profile', err instanceof Error ? err.message : undefined)
  } finally {
    loading.value = false
  }
}

watch(
  () => route.query.tab,
  (val) => {
    if (val === 'overview' || val === 'readings' || val === 'bills' || val === 'payments') {
      activeTab.value = val
    }
  },
  { immediate: true },
)

onMounted(loadCustomer)
</script>

<template>
  <div class="space-y-6">
    <div>
      <button
        type="button"
        class="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-blue-600"
        @click="router.push('/customers')"
      >
        <ArrowLeft class="h-4 w-4" /> Back to Customers
      </button>
    </div>

    <div v-if="loading" class="rounded-xl bg-white p-10 text-center text-sm text-slate-400">
      Loading customer profile...
    </div>

    <template v-else-if="customer">
      <!-- Customer Information Card -->
      <div class="rounded-xl bg-white p-6 shadow-xs ring-1 ring-slate-200">
        <div class="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <div class="flex flex-wrap items-center gap-2.5">
              <h2 class="text-xl font-bold text-slate-900">{{ getCustomerFullName(customer) }}</h2>
              <StatusBadge :status="customer.status" />
              <span
                v-if="customer.is_senior_citizen"
                class="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700"
              >
                Senior Citizen
              </span>
            </div>
            <p class="mt-1 text-xs font-mono text-slate-500">
              Account: {{ customer.account_number }} • Meter: {{ customer.active_meter?.meter_number || 'Unassigned' }}
            </p>
          </div>
          <button
            type="button"
            class="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            @click="editOpen = true"
          >
            <Pencil class="h-4 w-4" /> Edit Customer
          </button>
        </div>

        <dl class="mt-4 grid grid-cols-1 gap-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt class="text-slate-500">First / Middle / Last Name</dt>
            <dd class="mt-0.5 font-semibold text-slate-900">
              {{ customer.first_name }} {{ customer.middle_name || '—' }} {{ customer.last_name }}
            </dd>
          </div>
          <div>
            <dt class="text-slate-500">Gender</dt>
            <dd class="mt-0.5 font-semibold text-slate-900">{{ customer.gender }}</dd>
          </div>
          <div>
            <dt class="text-slate-500">Email</dt>
            <dd class="mt-0.5 font-semibold text-slate-900">{{ customer.email || '—' }}</dd>
          </div>
          <div>
            <dt class="text-slate-500">Contact Number</dt>
            <dd class="mt-0.5 font-semibold text-slate-900">{{ customer.contact_number }}</dd>
          </div>
          <div>
            <dt class="text-slate-500">Zone / Area</dt>
            <dd class="mt-0.5 font-semibold text-slate-900">
              {{ customer.zone?.area_name }} ({{ customer.zone?.area_code }})
            </dd>
          </div>
          <div class="sm:col-span-2">
            <dt class="text-slate-500">Address</dt>
            <dd class="mt-0.5 font-semibold text-slate-900">{{ customer.address }}</dd>
          </div>
          <div>
            <dt class="text-slate-500">Installation Date</dt>
            <dd class="mt-0.5 font-semibold text-slate-900">{{ formatDate(customer.installation_date) }}</dd>
          </div>
          <div class="sm:col-span-4">
            <dt class="text-slate-500">Notes</dt>
            <dd class="mt-0.5 text-slate-700">{{ customer.notes || 'No notes recorded.' }}</dd>
          </div>
        </dl>
      </div>

      <!-- Navigation Tabs -->
      <div class="border-b border-slate-200">
        <nav class="-mb-px flex flex-wrap gap-6">
          <button
            v-for="tab in tabs"
            :key="tab.key"
            type="button"
            class="inline-flex items-center gap-2 border-b-2 py-3 text-sm font-semibold transition-colors"
            :class="
              activeTab === tab.key
                ? 'border-blue-600 text-blue-600'
                : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-700'
            "
            @click="selectTab(tab.key)"
          >
            <component :is="tab.icon" class="h-4 w-4" />
            {{ tab.label }}
          </button>
        </nav>
      </div>

      <!-- Tab Panels -->
      <div v-if="activeTab === 'overview'" class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div class="rounded-xl bg-white p-5 shadow-xs ring-1 ring-slate-200">
          <p class="text-xs font-medium text-slate-500">Outstanding Balance</p>
          <p class="mt-1.5 text-2xl font-bold" :class="outstandingBalance > 0 ? 'text-red-600' : 'text-emerald-700'">
            {{ formatPeso(outstandingBalance) }}
          </p>
        </div>
        <div class="rounded-xl bg-white p-5 shadow-xs ring-1 ring-slate-200">
          <p class="text-xs font-medium text-slate-500">Total Confirmed Payments</p>
          <p class="mt-1.5 text-2xl font-bold text-emerald-700">{{ formatPeso(totalConfirmedPaid) }}</p>
        </div>
        <div class="rounded-xl bg-white p-5 shadow-xs ring-1 ring-slate-200">
          <p class="text-xs font-medium text-slate-500">Latest Reading</p>
          <p class="mt-1.5 text-2xl font-bold text-slate-900">
            {{ readings[0] ? `${formatNumber(readings[0].current_reading)} m³` : '—' }}
          </p>
          <p v-if="readings[0]" class="mt-0.5 text-xs text-slate-500">
            {{ readings[0].billing_period?.label }}
          </p>
        </div>
        <div class="rounded-xl bg-white p-5 shadow-xs ring-1 ring-slate-200">
          <p class="text-xs font-medium text-slate-500">Zone Rate</p>
          <p class="mt-1.5 text-2xl font-bold text-blue-700">
            {{ formatPeso(customer.zone?.rate_per_unit || 0) }} / m³
          </p>
        </div>
      </div>

      <CustomerReadingsTab
        v-else-if="activeTab === 'readings'"
        :customer="customer"
        @updated="loadCustomer"
      />

      <CustomerBillsTab
        v-else-if="activeTab === 'bills'"
        :customer="customer"
        @updated="loadCustomer"
      />

      <CustomerPaymentsTab
        v-else-if="activeTab === 'payments'"
        :customer="customer"
        @updated="loadCustomer"
      />

      <CustomerFormModal
        :open="editOpen"
        :zones="zones"
        :customer="customer"
        @close="editOpen = false"
        @saved="loadCustomer"
      />
    </template>
  </div>
</template>
