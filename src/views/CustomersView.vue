<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { Plus, Eye, Pencil, Archive, Search } from 'lucide-vue-next'
import { archiveCustomer, listCustomers } from '@/services/customersService'
import { listZonesWithCustomerCount } from '@/services/zonesService'
import type { Customer, Zone } from '@/types/database'
import { getCustomerFullName } from '@/utils/billing'
import { useToastStore } from '@/stores/toast'
import StatusBadge from '@/components/ui/StatusBadge.vue'
import PaginationBar from '@/components/ui/PaginationBar.vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import CustomerFormModal from '@/components/customers/CustomerFormModal.vue'

const toast = useToastStore()

const zones = ref<Zone[]>([])
const customers = ref<Customer[]>([])
const total = ref(0)
const loading = ref(true)

const filters = reactive({
  accountNumber: '',
  customerName: '',
  zoneId: '',
  status: '',
  page: 1,
  pageSize: 10,
})

const modalOpen = ref(false)
const editingCustomer = ref<Customer | null>(null)
const archiveTarget = ref<Customer | null>(null)
const archiving = ref(false)

async function loadCustomers() {
  loading.value = true
  try {
    const res = await listCustomers(filters)
    customers.value = res.rows
    total.value = res.total
  } catch (err: unknown) {
    toast.error('Failed to load customers', err instanceof Error ? err.message : undefined)
  } finally {
    loading.value = false
  }
}

function applyFilter() {
  filters.page = 1
  loadCustomers()
}

function resetFilter() {
  filters.accountNumber = ''
  filters.customerName = ''
  filters.zoneId = ''
  filters.status = ''
  filters.page = 1
  loadCustomers()
}

function openCreate() {
  editingCustomer.value = null
  modalOpen.value = true
}

function openEdit(c: Customer) {
  editingCustomer.value = c
  modalOpen.value = true
}

async function confirmArchive() {
  if (!archiveTarget.value) return
  archiving.value = true
  try {
    await archiveCustomer(archiveTarget.value.id)
    toast.success('Customer archived', `${getCustomerFullName(archiveTarget.value)} was archived.`)
    archiveTarget.value = null
    await loadCustomers()
  } catch (err: unknown) {
    toast.error('Failed to archive customer', err instanceof Error ? err.message : undefined)
  } finally {
    archiving.value = false
  }
}

onMounted(async () => {
  try {
    zones.value = await listZonesWithCustomerCount()
  } catch {
    // ignore
  }
  await loadCustomers()
})
</script>

<template>
  <div class="space-y-5">
    <!-- Filter Panel -->
    <div class="rounded-xl bg-white p-4 shadow-xs ring-1 ring-slate-200">
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div>
          <label class="block text-xs font-medium text-slate-600">Account Number</label>
          <div class="relative mt-1">
            <Search class="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              v-model="filters.accountNumber"
              type="text"
              placeholder="AWC-GL-..."
              class="w-full rounded-lg border border-slate-300 py-1.5 pl-8 pr-2.5 text-sm focus:border-blue-500 focus:outline-none"
              @keyup.enter="applyFilter"
            />
          </div>
        </div>
        <div>
          <label class="block text-xs font-medium text-slate-600">Customer Name</label>
          <input
            v-model="filters.customerName"
            type="text"
            placeholder="First or Last name"
            class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
            @keyup.enter="applyFilter"
          />
        </div>
        <div>
          <label class="block text-xs font-medium text-slate-600">Zone</label>
          <select
            v-model="filters.zoneId"
            class="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
          >
            <option value="">All Zones</option>
            <option v-for="z in zones" :key="z.id" :value="z.id">{{ z.area_name }}</option>
          </select>
        </div>
        <div>
          <label class="block text-xs font-medium text-slate-600">Status</label>
          <select
            v-model="filters.status"
            class="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
          >
            <option value="">All Statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </div>
        <div class="flex items-end gap-2">
          <button
            type="button"
            class="flex-1 rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700"
            @click="applyFilter"
          >
            Apply Filter
          </button>
          <button
            type="button"
            class="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            @click="resetFilter"
          >
            Reset
          </button>
        </div>
      </div>
    </div>

    <div class="flex justify-end">
      <button
        type="button"
        class="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-blue-700"
        @click="openCreate"
      >
        <Plus class="h-4 w-4" />
        Add Customer
      </button>
    </div>

    <!-- Customers Table -->
    <div class="overflow-hidden rounded-xl bg-white shadow-xs ring-1 ring-slate-200">
      <div class="overflow-x-auto">
        <table class="w-full text-left text-sm">
          <thead class="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
            <tr>
              <th class="px-4 py-3.5">Account Number</th>
              <th class="px-4 py-3.5">Customer Name</th>
              <th class="px-4 py-3.5">Zone</th>
              <th class="px-4 py-3.5">Address</th>
              <th class="px-4 py-3.5">Contact Number</th>
              <th class="px-4 py-3.5">Status</th>
              <th class="px-4 py-3.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-if="loading">
              <td colspan="7" class="px-4 py-10 text-center text-slate-400">Loading customers...</td>
            </tr>
            <tr v-else-if="customers.length === 0">
              <td colspan="7" class="px-4 py-10 text-center text-slate-400">
                No customers found matching your filters.
              </td>
            </tr>
            <tr v-for="c in customers" :key="c.id" class="hover:bg-slate-50/70">
              <td class="px-4 py-3 font-mono text-xs font-semibold text-slate-800">
                {{ c.account_number }}
              </td>
              <td class="px-4 py-3">
                <RouterLink :to="`/customers/${c.id}`" class="font-semibold text-blue-600 hover:underline">
                  {{ getCustomerFullName(c) }}
                </RouterLink>
                <span
                  v-if="c.is_senior_citizen"
                  class="ml-2 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700"
                >
                  Senior
                </span>
              </td>
              <td class="px-4 py-3 text-slate-700">{{ c.zone?.area_name || '—' }}</td>
              <td class="max-w-xs truncate px-4 py-3 text-slate-600">{{ c.address }}</td>
              <td class="px-4 py-3 text-slate-700">{{ c.contact_number }}</td>
              <td class="px-4 py-3"><StatusBadge :status="c.status" /></td>
              <td class="px-4 py-3 text-right">
                <div class="inline-flex items-center gap-1.5">
                  <RouterLink
                    :to="`/customers/${c.id}`"
                    class="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    <Eye class="h-3.5 w-3.5" /> View
                  </RouterLink>
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    @click="openEdit(c)"
                  >
                    <Pencil class="h-3.5 w-3.5" /> Edit
                  </button>
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                    @click="archiveTarget = c"
                  >
                    <Archive class="h-3.5 w-3.5" /> Archive
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <PaginationBar
        :page="filters.page"
        :page-size="filters.pageSize"
        :total="total"
        @update:page="filters.page = $event; loadCustomers()"
        @update:page-size="filters.pageSize = $event; filters.page = 1; loadCustomers()"
      />
    </div>

    <CustomerFormModal
      :open="modalOpen"
      :zones="zones"
      :customer="editingCustomer"
      @close="modalOpen = false"
      @saved="loadCustomers"
    />

    <ConfirmDialog
      :open="Boolean(archiveTarget)"
      title="Archive Customer Account"
      :message="`Archive ${archiveTarget ? getCustomerFullName(archiveTarget) : ''} (${archiveTarget?.account_number})? Historical bills and payment records will be preserved.`"
      confirm-text="Archive Customer"
      variant="danger"
      :loading="archiving"
      @confirm="confirmArchive"
      @cancel="archiveTarget = null"
    />
  </div>
</template>
