<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { Eye, Printer, CheckCircle2, XCircle, X } from 'lucide-vue-next'
import type { Customer, Payment } from '@/types/database'
import { listCustomerPayments, verifyPaymentStatus } from '@/services/billingService'
import { useAuthStore } from '@/stores/auth'
import { useSettingsStore } from '@/stores/settings'
import { useToastStore } from '@/stores/toast'
import { formatDate, formatPeso, getCustomerFullName } from '@/utils/billing'
import { buildPaymentReceiptPdf } from '@/utils/soaPdf'
import StatusBadge from '@/components/ui/StatusBadge.vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'

const props = defineProps<{
  customer: Customer
}>()

const emit = defineEmits<{
  updated: []
}>()

const auth = useAuthStore()
const settings = useSettingsStore()
const toast = useToastStore()

const payments = ref<Payment[]>([])
const loading = ref(true)
const selectedPayment = ref<Payment | null>(null)
const verifyAction = ref<{ payment: Payment; status: 'confirmed' | 'rejected' | 'void' } | null>(null)
const verifying = ref(false)

async function loadPayments() {
  loading.value = true
  try {
    payments.value = await listCustomerPayments(props.customer.id)
  } catch (err: unknown) {
    toast.error('Failed to load payments', err instanceof Error ? err.message : undefined)
  } finally {
    loading.value = false
  }
}

function printReceipt(payment: Payment) {
  const doc = buildPaymentReceiptPdf(
    payment,
    settings.company,
    getCustomerFullName(props.customer),
    props.customer.account_number,
  )
  const blobUrl = doc.output('bloburl')
  window.open(blobUrl, '_blank')
}

async function confirmVerify() {
  if (!verifyAction.value) return
  verifying.value = true
  try {
    await verifyPaymentStatus(verifyAction.value.payment.id, verifyAction.value.status)
    toast.success(`Payment ${verifyAction.value.status}`)
    verifyAction.value = null
    selectedPayment.value = null
    await loadPayments()
    emit('updated')
  } catch (err: unknown) {
    toast.error('Action failed', err instanceof Error ? err.message : undefined)
  } finally {
    verifying.value = false
  }
}

onMounted(loadPayments)
</script>

<template>
  <div class="space-y-4">
    <div class="flex items-center justify-between">
      <div>
        <h3 class="text-base font-bold text-slate-900">Payment Transactions</h3>
        <p class="text-xs text-slate-500">
          Confirmed payments automatically update invoice balances and collection reports.
        </p>
      </div>
    </div>

    <div class="overflow-hidden rounded-xl bg-white shadow-xs ring-1 ring-slate-200">
      <div class="overflow-x-auto">
        <table class="w-full text-left text-sm">
          <thead class="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase text-slate-600">
            <tr>
              <th class="px-4 py-3">Date Paid</th>
              <th class="px-4 py-3">Amount Paid</th>
              <th class="px-4 py-3">Reference Number</th>
              <th class="px-4 py-3">Payment Method</th>
              <th class="px-4 py-3">Status</th>
              <th class="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-if="loading">
              <td colspan="6" class="px-4 py-8 text-center text-slate-400">Loading payments...</td>
            </tr>
            <tr v-else-if="payments.length === 0">
              <td colspan="6" class="px-4 py-8 text-center text-slate-400">
                No payment transactions recorded for this customer.
              </td>
            </tr>
            <tr v-for="p in payments" :key="p.id" class="hover:bg-slate-50/70">
              <td class="px-4 py-3 text-slate-700">{{ formatDate(p.date_paid) }}</td>
              <td class="px-4 py-3 font-bold text-slate-900">{{ formatPeso(p.amount_paid) }}</td>
              <td class="px-4 py-3 font-mono text-xs text-slate-700">
                {{ p.reference_number || p.receipt_number }}
              </td>
              <td class="px-4 py-3 text-slate-700">{{ p.payment_method }}</td>
              <td class="px-4 py-3"><StatusBadge :status="p.payment_status" /></td>
              <td class="px-4 py-3 text-right">
                <div class="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    @click="selectedPayment = p"
                  >
                    <Eye class="h-3.5 w-3.5" /> View Payment
                  </button>
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    @click="printReceipt(p)"
                  >
                    <Printer class="h-3.5 w-3.5" /> Receipt
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- View Payment Information Modal -->
    <Teleport to="body">
      <div
        v-if="selectedPayment"
        class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      >
        <div class="w-full max-w-lg rounded-xl bg-white p-6 shadow-xl">
          <div class="flex items-center justify-between border-b border-slate-200 pb-3">
            <div>
              <h3 class="text-base font-bold text-slate-900">Payment Information</h3>
              <p class="text-xs font-mono text-slate-500">{{ selectedPayment.receipt_number }}</p>
            </div>
            <button
              type="button"
              class="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              @click="selectedPayment = null"
            >
              <X class="h-4 w-4" />
            </button>
          </div>

          <dl class="mt-4 grid grid-cols-2 gap-3 text-xs">
            <div class="rounded-lg bg-slate-50 p-2.5">
              <dt class="text-slate-500">Reference Number</dt>
              <dd class="mt-0.5 font-mono font-semibold text-slate-900">
                {{ selectedPayment.reference_number || '—' }}
              </dd>
            </div>
            <div class="rounded-lg bg-slate-50 p-2.5">
              <dt class="text-slate-500">Amount Paid</dt>
              <dd class="mt-0.5 text-sm font-bold text-emerald-700">
                {{ formatPeso(selectedPayment.amount_paid) }}
              </dd>
            </div>
            <div class="rounded-lg bg-slate-50 p-2.5">
              <dt class="text-slate-500">Payment Method</dt>
              <dd class="mt-0.5 font-semibold text-slate-900">{{ selectedPayment.payment_method }}</dd>
            </div>
            <div class="rounded-lg bg-slate-50 p-2.5">
              <dt class="text-slate-500">Billing Period</dt>
              <dd class="mt-0.5 font-semibold text-slate-900">
                {{ selectedPayment.invoice?.billing_period?.label || '—' }}
              </dd>
            </div>
            <div class="rounded-lg bg-slate-50 p-2.5">
              <dt class="text-slate-500">Date Paid</dt>
              <dd class="mt-0.5 font-semibold text-slate-900">{{ formatDate(selectedPayment.date_paid) }}</dd>
            </div>
            <div class="rounded-lg bg-slate-50 p-2.5">
              <dt class="text-slate-500">Payment Status</dt>
              <dd class="mt-1"><StatusBadge :status="selectedPayment.payment_status" /></dd>
            </div>
            <div class="rounded-lg bg-slate-50 p-2.5">
              <dt class="text-slate-500">Customer Account Number</dt>
              <dd class="mt-0.5 font-mono font-semibold text-slate-900">{{ customer.account_number }}</dd>
            </div>
            <div class="rounded-lg bg-slate-50 p-2.5">
              <dt class="text-slate-500">Customer Name</dt>
              <dd class="mt-0.5 font-semibold text-slate-900">{{ getCustomerFullName(customer) }}</dd>
            </div>
            <div class="rounded-lg bg-slate-50 p-2.5">
              <dt class="text-slate-500">Received By</dt>
              <dd class="mt-0.5 font-semibold text-slate-900">
                {{ selectedPayment.received_profile?.full_name || selectedPayment.received_profile?.email || 'Staff' }}
              </dd>
            </div>
            <div class="rounded-lg bg-slate-50 p-2.5">
              <dt class="text-slate-500">Remarks</dt>
              <dd class="mt-0.5 text-slate-800">{{ selectedPayment.remarks || '—' }}</dd>
            </div>
          </dl>

          <div class="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
            <div v-if="auth.isAdmin && selectedPayment.payment_status === 'pending'" class="flex gap-2">
              <button
                type="button"
                class="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                @click="verifyAction = { payment: selectedPayment, status: 'confirmed' }"
              >
                <CheckCircle2 class="h-3.5 w-3.5" /> Confirm Payment
              </button>
              <button
                type="button"
                class="inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                @click="verifyAction = { payment: selectedPayment, status: 'rejected' }"
              >
                <XCircle class="h-3.5 w-3.5" /> Reject
              </button>
            </div>
            <div class="ml-auto flex gap-2">
              <button
                type="button"
                class="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                @click="printReceipt(selectedPayment)"
              >
                <Printer class="h-3.5 w-3.5" /> Print Receipt
              </button>
              <button
                type="button"
                class="rounded-lg border border-slate-300 px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                @click="selectedPayment = null"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      </div>
    </Teleport>

    <ConfirmDialog
      :open="Boolean(verifyAction)"
      title="Verify Payment Status"
      :message="`Mark payment ${verifyAction?.payment.receipt_number} (${formatPeso(verifyAction?.payment.amount_paid)}) as ${verifyAction?.status}?`"
      :confirm-text="verifyAction?.status === 'confirmed' ? 'Confirm Payment' : 'Reject Payment'"
      :variant="verifyAction?.status === 'confirmed' ? 'primary' : 'danger'"
      :loading="verifying"
      @confirm="confirmVerify"
      @cancel="verifyAction = null"
    />
  </div>
</template>
