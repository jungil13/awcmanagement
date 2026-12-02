<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import dayjs from 'dayjs'
import { X } from 'lucide-vue-next'
import type { Invoice, PaymentMethod } from '@/types/database'
import { recordPayment } from '@/services/billingService'
import { useAuthStore } from '@/stores/auth'
import { useToastStore } from '@/stores/toast'
import { formatPeso } from '@/utils/billing'

const props = defineProps<{
  open: boolean
  invoice: Invoice | null
}>()

const emit = defineEmits<{
  close: []
  saved: []
}>()

const auth = useAuthStore()
const toast = useToastStore()
const saving = ref(false)
const errorMsg = ref('')

const form = reactive({
  amount_paid: 0,
  payment_method: 'Cash' as PaymentMethod,
  reference_number: '',
  date_paid: dayjs().format('YYYY-MM-DD'),
  remarks: '',
  confirm_immediately: true,
})

const remainingAfterPayment = computed(() => {
  if (!props.invoice) return 0
  return Math.max(0, Number(props.invoice.balance_due) - Number(form.amount_paid || 0))
})

watch(
  () => [props.open, props.invoice] as const,
  ([isOpen, inv]) => {
    if (!isOpen || !inv) return
    errorMsg.value = ''
    form.amount_paid = Number(inv.balance_due)
    form.payment_method = 'Cash'
    form.reference_number = ''
    form.date_paid = dayjs().format('YYYY-MM-DD')
    form.remarks = ''
    form.confirm_immediately = auth.isAdmin
  },
  { immediate: true },
)

async function handleSubmit() {
  if (!props.invoice) return
  errorMsg.value = ''
  if (form.amount_paid <= 0) {
    errorMsg.value = 'Amount paid must be greater than zero.'
    return
  }
  if (form.amount_paid > Number(props.invoice.balance_due)) {
    errorMsg.value = 'Amount paid cannot exceed the remaining invoice balance.'
    return
  }

  saving.value = true
  try {
    const p = await recordPayment({
      customerId: props.invoice.customer_id,
      invoiceId: props.invoice.id,
      amountPaid: Number(form.amount_paid),
      paymentMethod: form.payment_method,
      referenceNumber: form.reference_number.trim(),
      datePaid: form.date_paid,
      remarks: form.remarks.trim(),
      confirmImmediately: form.confirm_immediately,
    })
    toast.success(
      'Payment recorded',
      `Receipt ${p.receipt_number} (${formatPeso(p.amount_paid)}) saved as ${p.payment_status}.`,
    )
    emit('saved')
    emit('close')
  } catch (err: unknown) {
    errorMsg.value = err instanceof Error ? err.message : 'Failed to record payment.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open && invoice"
      class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
    >
      <div class="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
        <div class="flex items-center justify-between border-b border-slate-200 pb-3">
          <h3 class="text-base font-bold text-slate-900">Record Payment</h3>
          <button
            type="button"
            class="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
            @click="emit('close')"
          >
            <X class="h-4 w-4" />
          </button>
        </div>

        <div v-if="errorMsg" class="mt-3 rounded-lg bg-red-50 p-3 text-xs text-red-700">
          {{ errorMsg }}
        </div>

        <form class="mt-4 space-y-3.5" @submit.prevent="handleSubmit">
          <div class="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3 text-xs">
            <div>
              <span class="text-slate-500">Invoice Number</span>
              <p class="font-semibold text-slate-900">{{ invoice.invoice_number }}</p>
            </div>
            <div>
              <span class="text-slate-500">Billing Period</span>
              <p class="font-semibold text-slate-900">{{ invoice.billing_period?.label || '—' }}</p>
            </div>
            <div>
              <span class="text-slate-500">Current Balance</span>
              <p class="font-bold text-red-600">{{ formatPeso(invoice.balance_due) }}</p>
            </div>
            <div>
              <span class="text-slate-500">After Payment</span>
              <p class="font-bold text-emerald-700">{{ formatPeso(remainingAfterPayment) }}</p>
            </div>
          </div>

          <div>
            <label class="block text-xs font-semibold text-slate-700">Amount Paid (₱) *</label>
            <input
              v-model.number="form.amount_paid"
              type="number"
              step="0.01"
              min="0.01"
              :max="invoice.balance_due"
              required
              class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold focus:border-blue-500 focus:outline-none"
            />
            <p class="mt-1 text-[11px] text-slate-500">Partial payments are supported.</p>
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-semibold text-slate-700">Payment Method *</label>
              <select
                v-model="form.payment_method"
                class="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              >
                <option value="Cash">Cash</option>
                <option value="M. Lhuillier">M. Lhuillier</option>
                <option value="GCash">GCash</option>
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-700">Date Paid *</label>
              <input
                v-model="form.date_paid"
                type="date"
                required
                class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label class="block text-xs font-semibold text-slate-700">Reference Number</label>
            <input
              v-model="form.reference_number"
              type="text"
              placeholder="e.g. SFCSSAD45645"
              class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label class="block text-xs font-semibold text-slate-700">Remarks</label>
            <input
              v-model="form.remarks"
              type="text"
              placeholder="Optional payment note"
              class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>

          <label class="flex items-center gap-2 text-xs text-slate-700">
            <input v-model="form.confirm_immediately" type="checkbox" class="rounded" />
            Mark payment as confirmed immediately (verified by staff)
          </label>

          <div class="flex justify-end gap-3 pt-2">
            <button
              type="button"
              class="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              @click="emit('close')"
            >
              Cancel
            </button>
            <button
              type="submit"
              :disabled="saving"
              class="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {{ saving ? 'Recording...' : 'Save Payment' }}
            </button>
          </div>
        </form>
      </div>
    </div>
  </Teleport>
</template>
