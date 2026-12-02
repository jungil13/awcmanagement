<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  FileText,
  Plus,
  ExternalLink,
  CreditCard,
  ChevronDown,
  ChevronUp,
  Pencil,
  Trash2,
  X,
} from 'lucide-vue-next'
import type {
  AdditionalFee,
  BillingPeriod,
  Customer,
  Invoice,
  MeterReading,
} from '@/types/database'
import {
  deleteAdditionalFee,
  generateInvoiceForCustomer,
  listAdditionalFees,
  listBillingPeriods,
  listCustomerInvoices,
  listCustomerReadings,
  saveAdditionalFee,
} from '@/services/billingService'
import { useAuthStore } from '@/stores/auth'
import { useToastStore } from '@/stores/toast'
import { formatDate, formatNumber, formatPeso, getErrorMessage } from '@/utils/billing'
import StatusBadge from '@/components/ui/StatusBadge.vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import RecordPaymentModal from '@/components/customers/RecordPaymentModal.vue'

const props = defineProps<{
  customer: Customer
}>()

const emit = defineEmits<{
  updated: []
}>()

const router = useRouter()
const auth = useAuthStore()
const toast = useToastStore()

const invoices = ref<Invoice[]>([])
const periods = ref<BillingPeriod[]>([])
const readings = ref<MeterReading[]>([])
const fees = ref<AdditionalFee[]>([])
const loading = ref(true)

const selectedPeriodId = ref('')
const generating = ref(false)
const showCurrentBreakdown = ref(false)
const expandedInvoiceId = ref<string | null>(null)

const paymentInvoice = ref<Invoice | null>(null)

const feeModalOpen = ref(false)
const editingFee = ref<AdditionalFee | null>(null)
const savingFee = ref(false)
const feeForm = reactive({
  billing_period_id: '',
  description: '',
  amount: 0,
  status: 'pending' as 'pending' | 'applied' | 'waived',
})
const deleteFeeTarget = ref<AdditionalFee | null>(null)
const deletingFee = ref(false)

const currentBill = computed(() => invoices.value[0] || null)

async function loadData() {
  loading.value = true
  try {
    const [invList, pList, rList, fList] = await Promise.all([
      listCustomerInvoices(props.customer.id),
      listBillingPeriods(),
      listCustomerReadings(props.customer.id),
      listAdditionalFees(props.customer.id),
    ])
    invoices.value = invList
    periods.value = pList
    readings.value = rList
    fees.value = fList
    if (!selectedPeriodId.value && pList.length > 0) {
      selectedPeriodId.value = pList[0].id
    }
  } catch (err: unknown) {
    toast.error('Failed to load billing records', err instanceof Error ? err.message : undefined)
  } finally {
    loading.value = false
  }
}

async function handleGenerateBill() {
  if (!selectedPeriodId.value) {
    toast.warning('Select a billing period first')
    return
  }

  const matchingReading = readings.value.find(
    (r) => r.billing_period_id === selectedPeriodId.value && r.is_current,
  )
  if (!matchingReading) {
    toast.error('Missing reading', 'No meter reading exists for this billing period.')
    return
  }
  if (matchingReading.status !== 'verified' || matchingReading.is_flagged) {
    toast.error(
      'Unverified reading',
      'Only verified readings can be billed. Please review and verify flagged readings first.',
    )
    return
  }

  generating.value = true
  try {
    const inv = await generateInvoiceForCustomer({
      customerId: props.customer.id,
      billingPeriodId: selectedPeriodId.value,
    })
    toast.success('Bill generated!', `Invoice ${inv.invoice_number} — ${formatPeso(inv.total_amount_due)}`)
    await loadData()
    emit('updated')
  } catch (err: unknown) {
    toast.error('Unable to generate bill', getErrorMessage(err))
  } finally {
    generating.value = false
  }
}

function viewInvoiceInNewTab(invoiceId: string) {
  const href = router.resolve(`/invoices/${invoiceId}/soa`).href
  window.open(href, '_blank', 'noopener')
}

function openAddFee() {
  editingFee.value = null
  feeForm.billing_period_id = selectedPeriodId.value || periods.value[0]?.id || ''
  feeForm.description = ''
  feeForm.amount = 0
  feeForm.status = 'pending'
  feeModalOpen.value = true
}

function openEditFee(fee: AdditionalFee) {
  editingFee.value = fee
  feeForm.billing_period_id = fee.billing_period_id
  feeForm.description = fee.description
  feeForm.amount = Number(fee.amount)
  feeForm.status = fee.status
  feeModalOpen.value = true
}

async function handleSaveFee() {
  savingFee.value = true
  try {
    await saveAdditionalFee({
      id: editingFee.value?.id,
      customer_id: props.customer.id,
      billing_period_id: feeForm.billing_period_id,
      description: feeForm.description,
      amount: Number(feeForm.amount),
      status: feeForm.status,
      created_by: auth.user?.id ?? null,
    })
    toast.success(editingFee.value ? 'Fee updated' : 'Additional fee added')
    feeModalOpen.value = false
    await loadData()
  } catch (err: unknown) {
    toast.error('Failed to save fee', err instanceof Error ? err.message : undefined)
  } finally {
    savingFee.value = false
  }
}

async function confirmDeleteFee() {
  if (!deleteFeeTarget.value) return
  deletingFee.value = true
  try {
    await deleteAdditionalFee(deleteFeeTarget.value.id)
    toast.success('Additional fee removed')
    deleteFeeTarget.value = null
    await loadData()
  } catch (err: unknown) {
    toast.error('Failed to remove fee', err instanceof Error ? err.message : undefined)
  } finally {
    deletingFee.value = false
  }
}

onMounted(loadData)
</script>

<template>
  <div class="space-y-6">
    <!-- Generate Bill Toolbar -->
    <div class="flex flex-wrap items-end justify-between gap-4 rounded-xl bg-white p-4 shadow-xs ring-1 ring-slate-200">
      <div class="flex flex-wrap items-end gap-3">
        <div>
          <label class="block text-xs font-semibold text-slate-600">Select Billing Period</label>
          <select
            v-model="selectedPeriodId"
            class="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
          >
            <option v-for="p in periods" :key="p.id" :value="p.id">{{ p.label }}</option>
          </select>
        </div>
        <button
          type="button"
          :disabled="generating || !selectedPeriodId"
          class="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          @click="handleGenerateBill"
        >
          <FileText class="h-4 w-4" />
          {{ generating ? 'Generating...' : 'Generate Bill' }}
        </button>
      </div>
      <p class="text-xs text-slate-500">
        Only verified meter readings can generate finalized invoices.
      </p>
    </div>

    <!-- Current Bill Summary -->
    <div v-if="currentBill" class="rounded-xl bg-white p-6 shadow-xs ring-1 ring-slate-200">
      <div class="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
        <div>
          <span class="text-xs font-semibold uppercase tracking-wider text-blue-700">Current Bill</span>
          <h3 class="mt-1 text-xl font-bold text-slate-900">
            {{ currentBill.billing_period?.label || 'Latest Billing' }}
          </h3>
          <p class="text-xs text-slate-500">
            Billing Period:
            {{ formatDate(currentBill.billing_period?.period_start) }} –
            {{ formatDate(currentBill.billing_period?.period_end) }}
          </p>
        </div>
        <div class="text-right">
          <StatusBadge :status="currentBill.status" />
          <p class="mt-2 text-2xl font-bold text-slate-900">{{ formatPeso(currentBill.balance_due) }}</p>
          <p class="text-xs text-slate-500">
            Total Billed: {{ formatPeso(currentBill.total_amount_due) }} • Due {{ formatDate(currentBill.due_date) }}
          </p>
        </div>
      </div>

      <div class="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4 text-sm">
        <div>
          <span class="text-xs text-slate-500">Meter Reading</span>
          <p class="font-semibold text-slate-900">{{ formatNumber(currentBill.present_reading) }} m³</p>
        </div>
        <div>
          <span class="text-xs text-slate-500">Previous Reading</span>
          <p class="font-semibold text-slate-900">{{ formatNumber(currentBill.previous_reading) }} m³</p>
        </div>
        <div>
          <span class="text-xs text-slate-500">Consumption</span>
          <p class="font-semibold text-blue-700">{{ formatNumber(currentBill.consumption) }} m³</p>
        </div>
        <div>
          <span class="text-xs text-slate-500">Due Date</span>
          <p class="font-semibold text-slate-900">{{ formatDate(currentBill.due_date) }}</p>
        </div>
      </div>

      <div class="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          class="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:underline"
          @click="showCurrentBreakdown = !showCurrentBreakdown"
        >
          <component :is="showCurrentBreakdown ? ChevronUp : ChevronDown" class="h-4 w-4" />
          {{ showCurrentBreakdown ? 'Hide More Information' : 'More Information' }}
        </button>
        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          @click="viewInvoiceInNewTab(currentBill.id)"
        >
          <ExternalLink class="h-3.5 w-3.5" /> View Invoice (SOA PDF)
        </button>
        <button
          v-if="currentBill.balance_due > 0"
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
          @click="paymentInvoice = currentBill"
        >
          <CreditCard class="h-3.5 w-3.5" /> Record Payment
        </button>
      </div>

      <div v-if="showCurrentBreakdown" class="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-4 text-xs sm:grid-cols-5">
        <div><span class="text-slate-500">Previous Reading</span><p class="font-semibold">{{ formatNumber(currentBill.previous_reading) }} m³</p></div>
        <div><span class="text-slate-500">Present Reading</span><p class="font-semibold">{{ formatNumber(currentBill.present_reading) }} m³</p></div>
        <div><span class="text-slate-500">Consumption</span><p class="font-semibold">{{ formatNumber(currentBill.consumption) }} m³</p></div>
        <div><span class="text-slate-500">Rate per Unit</span><p class="font-semibold">{{ formatPeso(currentBill.rate_per_unit_snapshot) }}</p></div>
        <div><span class="text-slate-500">Water Charges</span><p class="font-semibold">{{ formatPeso(currentBill.water_charge) }}</p></div>
        <div><span class="text-slate-500">VAT ({{ currentBill.vat_rate_snapshot }}%)</span><p class="font-semibold">{{ formatPeso(currentBill.vat_amount) }}</p></div>
        <div><span class="text-slate-500">Senior Citizen Discount</span><p class="font-semibold text-emerald-700">-{{ formatPeso(currentBill.senior_discount_amount) }}</p></div>
        <div><span class="text-slate-500">Early Payment Discount</span><p class="font-semibold text-emerald-700">-{{ formatPeso(currentBill.early_payment_discount_amount) }}</p></div>
        <div><span class="text-slate-500">Additional Fees</span><p class="font-semibold">{{ formatPeso(currentBill.additional_fees_total) }}</p></div>
        <div><span class="text-slate-500">Late Penalties</span><p class="font-semibold text-red-600">{{ formatPeso(currentBill.penalty_amount) }}</p></div>
        <div><span class="text-slate-500">Total Amount Due</span><p class="font-bold text-slate-900">{{ formatPeso(currentBill.total_amount_due) }}</p></div>
        <div><span class="text-slate-500">Balance Due</span><p class="font-bold text-blue-700">{{ formatPeso(currentBill.balance_due) }}</p></div>
      </div>
    </div>

    <!-- Additional Fees Section -->
    <div class="rounded-xl bg-white p-5 shadow-xs ring-1 ring-slate-200">
      <div class="flex items-center justify-between">
        <div>
          <h3 class="text-sm font-bold text-slate-900">Additional Fees</h3>
          <p class="text-xs text-slate-500">Pending fees are automatically included when generating the period's invoice.</p>
        </div>
        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg border border-blue-600 px-3 py-1.5 text-xs font-semibold text-blue-600 hover:bg-blue-50"
          @click="openAddFee"
        >
          <Plus class="h-3.5 w-3.5" /> Add Fee
        </button>
      </div>

      <div class="mt-3 overflow-x-auto">
        <table class="w-full text-left text-xs">
          <thead class="border-b border-slate-200 bg-slate-50 text-slate-600">
            <tr>
              <th class="px-3 py-2.5">Description</th>
              <th class="px-3 py-2.5">Period</th>
              <th class="px-3 py-2.5">Amount</th>
              <th class="px-3 py-2.5">Status</th>
              <th class="px-3 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-if="fees.length === 0">
              <td colspan="5" class="px-3 py-6 text-center text-slate-400">No additional fees recorded.</td>
            </tr>
            <tr v-for="f in fees" :key="f.id">
              <td class="px-3 py-2.5 font-medium text-slate-900">{{ f.description }}</td>
              <td class="px-3 py-2.5 text-slate-600">{{ f.billing_period?.label || '—' }}</td>
              <td class="px-3 py-2.5 font-semibold">{{ formatPeso(f.amount) }}</td>
              <td class="px-3 py-2.5"><StatusBadge :status="f.status" /></td>
              <td class="px-3 py-2.5 text-right">
                <div v-if="f.status === 'pending'" class="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    class="rounded border border-slate-200 px-2 py-1 text-slate-700 hover:bg-slate-100"
                    @click="openEditFee(f)"
                  >
                    <Pencil class="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    class="rounded border border-red-200 px-2 py-1 text-red-600 hover:bg-red-50"
                    @click="deleteFeeTarget = f"
                  >
                    <Trash2 class="h-3 w-3" />
                  </button>
                </div>
                <span v-else class="text-[11px] text-slate-400">Finalized</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Billing Records -->
    <div class="rounded-xl bg-white p-5 shadow-xs ring-1 ring-slate-200">
      <h3 class="text-sm font-bold text-slate-900">Billing Records</h3>
      <div class="mt-3 space-y-3">
        <p v-if="loading" class="py-6 text-center text-xs text-slate-400">Loading billing records...</p>
        <p v-else-if="invoices.length === 0" class="py-6 text-center text-xs text-slate-400">
          No invoices generated for this customer yet.
        </p>

        <div
          v-for="inv in invoices"
          :key="inv.id"
          class="rounded-xl border border-slate-200 p-4"
        >
          <div class="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div class="flex items-center gap-2.5">
                <span class="font-bold text-slate-900">{{ inv.billing_period?.label || inv.invoice_number }}</span>
                <span class="font-mono text-xs text-slate-500">{{ inv.invoice_number }}</span>
                <StatusBadge :status="inv.status" />
              </div>
              <p class="mt-1 text-xs text-slate-500">
                Billing Period: {{ formatDate(inv.billing_period?.period_start) }} – {{ formatDate(inv.billing_period?.period_end) }}
                • Due: {{ formatDate(inv.due_date) }}
              </p>
            </div>

            <div class="flex flex-wrap items-center gap-4">
              <div class="text-right">
                <p class="text-xs text-slate-500">Total Amount</p>
                <p class="text-base font-bold text-slate-900">{{ formatPeso(inv.total_amount_due) }}</p>
                <p v-if="inv.balance_due > 0 && inv.balance_due < inv.total_amount_due" class="text-[11px] text-amber-700">
                  Balance: {{ formatPeso(inv.balance_due) }}
                </p>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  class="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  @click="viewInvoiceInNewTab(inv.id)"
                >
                  <ExternalLink class="h-3.5 w-3.5" /> View Invoice
                </button>
                <button
                  v-if="inv.balance_due > 0"
                  type="button"
                  class="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                  @click="paymentInvoice = inv"
                >
                  <CreditCard class="h-3.5 w-3.5" /> Record Payment
                </button>
                <button
                  type="button"
                  class="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  @click="expandedInvoiceId = expandedInvoiceId === inv.id ? null : inv.id"
                >
                  More Information
                </button>
              </div>
            </div>
          </div>

          <div
            v-if="expandedInvoiceId === inv.id"
            class="mt-3 grid grid-cols-2 gap-3 border-t border-slate-100 pt-3 text-xs sm:grid-cols-5"
          >
            <div><span class="text-slate-500">Prev / Present</span><p class="font-semibold">{{ inv.previous_reading }} → {{ inv.present_reading }} m³</p></div>
            <div><span class="text-slate-500">Water Charge</span><p class="font-semibold">{{ formatPeso(inv.water_charge) }}</p></div>
            <div><span class="text-slate-500">VAT</span><p class="font-semibold">{{ formatPeso(inv.vat_amount) }}</p></div>
            <div><span class="text-slate-500">Discounts</span><p class="font-semibold text-emerald-700">-{{ formatPeso(Number(inv.senior_discount_amount) + Number(inv.early_payment_discount_amount)) }}</p></div>
            <div><span class="text-slate-500">Fees / Penalties</span><p class="font-semibold">{{ formatPeso(Number(inv.additional_fees_total) + Number(inv.penalty_amount)) }}</p></div>
          </div>
        </div>
      </div>
    </div>

    <!-- Add/Edit Fee Modal -->
    <Teleport to="body">
      <div
        v-if="feeModalOpen"
        class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      >
        <div class="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
          <div class="flex items-center justify-between border-b border-slate-200 pb-3">
            <h3 class="text-base font-bold text-slate-900">
              {{ editingFee ? 'Edit Additional Fee' : 'Add Additional Fee' }}
            </h3>
            <button type="button" class="rounded p-1 text-slate-400 hover:bg-slate-100" @click="feeModalOpen = false">
              <X class="h-4 w-4" />
            </button>
          </div>
          <form class="mt-4 space-y-3.5" @submit.prevent="handleSaveFee">
            <div>
              <label class="block text-xs font-semibold text-slate-700">Billing Period</label>
              <select
                v-model="feeForm.billing_period_id"
                required
                class="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option v-for="p in periods" :key="p.id" :value="p.id">{{ p.label }}</option>
              </select>
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-700">Description *</label>
              <input
                v-model="feeForm.description"
                type="text"
                required
                placeholder="e.g. Reconnection Fee, Meter Maintenance"
                class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-semibold text-slate-700">Amount (₱) *</label>
                <input
                  v-model.number="feeForm.amount"
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-700">Status</label>
                <select
                  v-model="feeForm.status"
                  class="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="pending">Pending</option>
                  <option value="waived">Waived</option>
                </select>
              </div>
            </div>
            <div class="flex justify-end gap-3 pt-2">
              <button
                type="button"
                class="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
                @click="feeModalOpen = false"
              >
                Cancel
              </button>
              <button
                type="submit"
                :disabled="savingFee"
                class="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
              >
                {{ savingFee ? 'Saving...' : 'Save Fee' }}
              </button>
            </div>
          </form>
        </div>
      </div>
    </Teleport>

    <RecordPaymentModal
      :open="Boolean(paymentInvoice)"
      :invoice="paymentInvoice"
      @close="paymentInvoice = null"
      @saved="loadData(); emit('updated')"
    />

    <ConfirmDialog
      :open="Boolean(deleteFeeTarget)"
      title="Remove Additional Fee"
      :message="`Remove '${deleteFeeTarget?.description}' (${formatPeso(deleteFeeTarget?.amount)})?`"
      confirm-text="Remove Fee"
      variant="danger"
      :loading="deletingFee"
      @confirm="confirmDeleteFee"
      @cancel="deleteFeeTarget = null"
    />
  </div>
</template>
