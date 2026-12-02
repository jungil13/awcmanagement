<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import dayjs from 'dayjs'
import { Plus, Pencil, Trash2, CheckCircle2, AlertTriangle, X } from 'lucide-vue-next'
import type { BillingPeriod, Customer, MeterReading } from '@/types/database'
import {
  correctMeterReading,
  createBillingPeriod,
  createMeterReading,
  deleteMeterReading,
  getLatestVerifiedReading,
  listBillingPeriods,
  listCustomerReadings,
  verifyFlaggedReading,
} from '@/services/billingService'
import { useAuthStore } from '@/stores/auth'
import { useSettingsStore } from '@/stores/settings'
import { useToastStore } from '@/stores/toast'
import { evaluateReadingAnomaly, formatDate, formatNumber } from '@/utils/billing'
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

const readings = ref<MeterReading[]>([])
const periods = ref<BillingPeriod[]>([])
const loading = ref(true)
const prevVerifiedReading = ref(0)

const modalOpen = ref(false)
const editingReading = ref<MeterReading | null>(null)
const saving = ref(false)
const showNewPeriod = ref(false)
const deleteTarget = ref<MeterReading | null>(null)
const deleting = ref(false)

const form = reactive({
  billing_period_id: '',
  reading_date: dayjs().format('YYYY-MM-DD'),
  current_reading: 0,
  is_rollover: false,
  allow_inactive_override: false,
  correction_note: '',
})

const newPeriod = reactive({
  label: dayjs().format('MMMM YYYY'),
  period_start: dayjs().startOf('month').format('YYYY-MM-DD'),
  period_end: dayjs().endOf('month').format('YYYY-MM-DD'),
  due_date: dayjs().add(1, 'month').date(15).format('YYYY-MM-DD'),
})

const basePreviousReading = computed(() =>
  editingReading.value ? Number(editingReading.value.previous_reading) : prevVerifiedReading.value,
)

const consumptionPreview = computed(() => {
  const history = readings.value
    .filter((r) => r.status === 'verified' && r.id !== editingReading.value?.id)
    .map((r) => Number(r.consumption))

  return evaluateReadingAnomaly(basePreviousReading.value, Number(form.current_reading || 0), history, {
    isRollover: form.is_rollover,
    highMultiplier: settings.billing.anomaly_high_multiplier,
    minThreshold: settings.billing.anomaly_min_threshold,
  })
})

async function loadData() {
  loading.value = true
  try {
    const [rList, pList, prevVal] = await Promise.all([
      listCustomerReadings(props.customer.id),
      listBillingPeriods(),
      getLatestVerifiedReading(props.customer.id),
    ])
    readings.value = rList
    periods.value = pList
    prevVerifiedReading.value = prevVal
    if (!form.billing_period_id && pList.length > 0) {
      form.billing_period_id = pList[0].id
    }
  } catch (err: unknown) {
    toast.error('Failed to load meter readings', err instanceof Error ? err.message : undefined)
  } finally {
    loading.value = false
  }
}

function openCreate() {
  editingReading.value = null
  showNewPeriod.value = false
  form.reading_date = dayjs().format('YYYY-MM-DD')
  form.current_reading = prevVerifiedReading.value
  form.is_rollover = false
  form.allow_inactive_override = false
  form.correction_note = ''
  if (periods.value.length > 0 && !form.billing_period_id) {
    form.billing_period_id = periods.value[0].id
  }
  modalOpen.value = true
}

function openEdit(r: MeterReading) {
  editingReading.value = r
  showNewPeriod.value = false
  form.billing_period_id = r.billing_period_id
  form.reading_date = r.reading_date
  form.current_reading = Number(r.current_reading)
  form.is_rollover = r.is_rollover_or_replacement
  form.correction_note = ''
  modalOpen.value = true
}

async function handleCreatePeriod() {
  try {
    const created = await createBillingPeriod({ ...newPeriod })
    periods.value.unshift(created)
    form.billing_period_id = created.id
    showNewPeriod.value = false
    toast.success('Billing period created', created.label)
  } catch (err: unknown) {
    toast.error('Failed to create period', err instanceof Error ? err.message : undefined)
  }
}

async function handleSubmit() {
  saving.value = true
  try {
    if (editingReading.value) {
      await correctMeterReading({
        readingId: editingReading.value.id,
        newCurrentReading: Number(form.current_reading),
        readingDate: form.reading_date,
        correctionNote: form.correction_note || 'Administrative correction',
        isRollover: form.is_rollover,
      })
      toast.success('Meter reading updated', 'Previous reading preserved in audit history.')
    } else {
      const saved = await createMeterReading({
        customerId: props.customer.id,
        meterId: props.customer.active_meter?.id ?? null,
        billingPeriodId: form.billing_period_id,
        readingDate: form.reading_date,
        currentReading: Number(form.current_reading),
        isRollover: form.is_rollover,
        customerStatus: props.customer.status,
        allowInactiveOverride: form.allow_inactive_override && auth.isAdmin,
        userId: auth.user?.id ?? null,
        highMultiplier: settings.billing.anomaly_high_multiplier,
        minThreshold: settings.billing.anomaly_min_threshold,
      })
      if (saved.is_flagged) {
        toast.warning('Reading saved & flagged for review', saved.flag_reason)
      } else {
        toast.success('Meter reading created', `Consumption: ${saved.consumption} m³`)
      }
    }
    modalOpen.value = false
    await loadData()
    emit('updated')
  } catch (err: unknown) {
    toast.error('Unable to save reading', err instanceof Error ? err.message : undefined)
  } finally {
    saving.value = false
  }
}

async function handleVerify(r: MeterReading) {
  if (!auth.user) return
  try {
    await verifyFlaggedReading(r.id, auth.user.id)
    toast.success('Reading verified', 'This meter reading is now eligible for billing.')
    await loadData()
    emit('updated')
  } catch (err: unknown) {
    toast.error('Failed to verify reading', err instanceof Error ? err.message : undefined)
  }
}

async function confirmDelete() {
  if (!deleteTarget.value) return
  deleting.value = true
  try {
    await deleteMeterReading(deleteTarget.value.id)
    toast.success('Meter reading deleted')
    deleteTarget.value = null
    await loadData()
    emit('updated')
  } catch (err: unknown) {
    toast.error('Cannot delete reading', err instanceof Error ? err.message : undefined)
    deleteTarget.value = null
  } finally {
    deleting.value = false
  }
}

onMounted(loadData)
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h3 class="text-base font-bold text-slate-900">Meter Readings</h3>
        <p class="text-xs text-slate-500">
          Latest verified reading: <span class="font-semibold text-slate-800">{{ formatNumber(prevVerifiedReading) }} m³</span>
        </p>
      </div>
      <button
        type="button"
        class="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
        @click="openCreate"
      >
        <Plus class="h-4 w-4" />
        Add Meter Reading
      </button>
    </div>

    <div class="overflow-hidden rounded-xl bg-white shadow-xs ring-1 ring-slate-200">
      <div class="overflow-x-auto">
        <table class="w-full text-left text-sm">
          <thead class="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase text-slate-600">
            <tr>
              <th class="px-4 py-3">Billing Period</th>
              <th class="px-4 py-3">Reading Date</th>
              <th class="px-4 py-3">Meter Reading (m³)</th>
              <th class="px-4 py-3">Previous Reading (m³)</th>
              <th class="px-4 py-3">Consumption (m³)</th>
              <th class="px-4 py-3">Status</th>
              <th class="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-if="loading">
              <td colspan="7" class="px-4 py-8 text-center text-slate-400">Loading readings...</td>
            </tr>
            <tr v-else-if="readings.length === 0">
              <td colspan="7" class="px-4 py-8 text-center text-slate-400">
                No meter readings recorded yet.
              </td>
            </tr>
            <tr v-for="r in readings" :key="r.id" class="hover:bg-slate-50/70">
              <td class="px-4 py-3 font-medium text-slate-900">
                {{ r.billing_period?.label || '—' }}
              </td>
              <td class="px-4 py-3 text-slate-600">{{ formatDate(r.reading_date) }}</td>
              <td class="px-4 py-3 font-semibold text-slate-900">{{ formatNumber(r.current_reading) }} m³</td>
              <td class="px-4 py-3 text-slate-600">{{ formatNumber(r.previous_reading) }} m³</td>
              <td class="px-4 py-3 font-bold text-blue-700">{{ formatNumber(r.consumption) }} m³</td>
              <td class="px-4 py-3">
                <div class="space-y-1">
                  <StatusBadge :status="r.status" />
                  <p v-if="r.is_flagged && r.flag_reason" class="text-[11px] text-red-600">
                    {{ r.flag_reason }}
                  </p>
                </div>
              </td>
              <td class="px-4 py-3 text-right">
                <div class="inline-flex items-center gap-1.5">
                  <button
                    v-if="r.status !== 'verified' && auth.isAdmin"
                    type="button"
                    class="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                    @click="handleVerify(r)"
                  >
                    <CheckCircle2 class="h-3.5 w-3.5" /> Verify
                  </button>
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    @click="openEdit(r)"
                  >
                    <Pencil class="h-3.5 w-3.5" /> Edit
                  </button>
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                    @click="deleteTarget = r"
                  >
                    <Trash2 class="h-3.5 w-3.5" /> Delete
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Add / Correct Meter Reading Modal -->
    <Teleport to="body">
      <div
        v-if="modalOpen"
        class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      >
        <div class="w-full max-w-lg rounded-xl bg-white p-6 shadow-xl">
          <div class="flex items-center justify-between border-b border-slate-200 pb-3">
            <h3 class="text-base font-bold text-slate-900">
              {{ editingReading ? 'Correct Meter Reading' : 'Add Meter Reading' }}
            </h3>
            <button
              type="button"
              class="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              @click="modalOpen = false"
            >
              <X class="h-4 w-4" />
            </button>
          </div>

          <form class="mt-4 space-y-4" @submit.prevent="handleSubmit">
            <div v-if="customer.status !== 'active' && !editingReading" class="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
              <p class="font-semibold">Inactive Account Warning</p>
              <p class="mt-0.5">This customer account is {{ customer.status }}. Administrator authorization is required to submit a reading.</p>
              <label v-if="auth.isAdmin" class="mt-2 flex items-center gap-2 font-medium">
                <input v-model="form.allow_inactive_override" type="checkbox" class="rounded" />
                Authorize reading for inactive account
              </label>
            </div>

            <div v-if="!editingReading">
              <div class="flex items-center justify-between">
                <label class="block text-xs font-semibold text-slate-700">Billing Period *</label>
                <button
                  type="button"
                  class="text-xs font-medium text-blue-600 hover:underline"
                  @click="showNewPeriod = !showNewPeriod"
                >
                  {{ showNewPeriod ? 'Select Existing' : '+ New Billing Period' }}
                </button>
              </div>

              <select
                v-if="!showNewPeriod"
                v-model="form.billing_period_id"
                required
                class="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              >
                <option value="" disabled>Select Billing Period</option>
                <option v-for="p in periods" :key="p.id" :value="p.id">
                  {{ p.label }} ({{ formatDate(p.period_start, 'MMM D') }} – {{ formatDate(p.period_end, 'MMM D, YYYY') }})
                </option>
              </select>

              <div v-else class="mt-2 space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                <input
                  v-model="newPeriod.label"
                  type="text"
                  placeholder="Label e.g. October 2025"
                  class="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
                <div class="grid grid-cols-3 gap-2">
                  <div>
                    <span class="text-[10px] text-slate-500">Start</span>
                    <input v-model="newPeriod.period_start" type="date" class="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs" />
                  </div>
                  <div>
                    <span class="text-[10px] text-slate-500">End</span>
                    <input v-model="newPeriod.period_end" type="date" class="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs" />
                  </div>
                  <div>
                    <span class="text-[10px] text-slate-500">Due Date</span>
                    <input v-model="newPeriod.due_date" type="date" class="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs" />
                  </div>
                </div>
                <button
                  type="button"
                  class="rounded bg-blue-600 px-3 py-1 text-xs font-medium text-white hover:bg-blue-700"
                  @click="handleCreatePeriod"
                >
                  Save Period
                </button>
              </div>
            </div>

            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-semibold text-slate-700">Reading Date *</label>
                <input
                  v-model="form.reading_date"
                  type="date"
                  required
                  class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-700">Previous Verified (m³)</label>
                <input
                  :value="basePreviousReading"
                  type="number"
                  disabled
                  class="mt-1 w-full rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-sm font-semibold text-slate-600"
                />
              </div>
            </div>

            <div>
              <label class="block text-xs font-semibold text-slate-700">Current Meter Reading (m³) *</label>
              <input
                v-model.number="form.current_reading"
                type="number"
                step="0.01"
                min="0"
                required
                class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold focus:border-blue-500 focus:outline-none"
              />
            </div>

            <label class="flex items-center gap-2 text-xs text-slate-700">
              <input v-model="form.is_rollover" type="checkbox" class="rounded" />
              Documented meter replacement or rollover (allows lower reading & flags for review)
            </label>

            <div v-if="editingReading">
              <label class="block text-xs font-semibold text-slate-700">Correction Reason *</label>
              <input
                v-model="form.correction_note"
                type="text"
                required
                placeholder="Reason for correcting reading"
                class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              />
            </div>

            <!-- Live Consumption Preview -->
            <div
              class="rounded-xl p-3.5 text-sm"
              :class="
                consumptionPreview.isNegative
                  ? 'bg-red-50 text-red-800 ring-1 ring-red-200'
                  : consumptionPreview.isFlagged
                    ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
                    : 'bg-blue-50 text-blue-900 ring-1 ring-blue-200'
              "
            >
              <div class="flex items-center justify-between">
                <span class="font-medium">Calculated Consumption:</span>
                <span class="text-lg font-bold">{{ formatNumber(consumptionPreview.consumption) }} m³</span>
              </div>
              <p v-if="consumptionPreview.isFlagged" class="mt-1.5 flex items-center gap-1.5 text-xs">
                <AlertTriangle class="h-3.5 w-3.5 shrink-0" />
                {{ consumptionPreview.flagReason }}
              </p>
            </div>

            <div class="flex justify-end gap-3 pt-2">
              <button
                type="button"
                class="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                @click="modalOpen = false"
              >
                Cancel
              </button>
              <button
                type="submit"
                :disabled="saving || consumptionPreview.isNegative"
                class="rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {{ saving ? 'Saving...' : editingReading ? 'Save Correction' : 'Create Reading' }}
              </button>
            </div>
          </form>
        </div>
      </div>
    </Teleport>

    <ConfirmDialog
      :open="Boolean(deleteTarget)"
      title="Delete Meter Reading"
      :message="`Delete meter reading for ${deleteTarget?.billing_period?.label}? Readings linked to an active invoice cannot be deleted.`"
      confirm-text="Delete Reading"
      variant="danger"
      :loading="deleting"
      @confirm="confirmDelete"
      @cancel="deleteTarget = null"
    />
  </div>
</template>
