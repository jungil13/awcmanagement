<script setup lang="ts">
import { reactive, ref, watch } from 'vue'
import { X, Wand2 } from 'lucide-vue-next'
import dayjs from 'dayjs'
import type { Customer, CustomerStatus, GenderType, Zone } from '@/types/database'
import {
  createCustomer,
  generateNextAccountNumber,
  updateCustomer,
} from '@/services/customersService'
import { useToastStore } from '@/stores/toast'

const props = defineProps<{
  open: boolean
  zones: Zone[]
  customer?: Customer | null
}>()

const emit = defineEmits<{
  close: []
  saved: [customer: Customer]
}>()

const toast = useToastStore()
const saving = ref(false)
const generatingAcc = ref(false)
const errorMessage = ref('')

const form = reactive({
  first_name: '',
  last_name: '',
  middle_name: '',
  gender: 'Prefer not to say' as GenderType,
  email: '',
  contact_number: '',
  zone_id: '',
  address: '',
  account_number: '',
  meter_number: '',
  installation_date: dayjs().format('YYYY-MM-DD'),
  status: 'active' as CustomerStatus,
  is_senior_citizen: false,
  notes: '',
})

watch(
  () => [props.open, props.customer] as const,
  ([isOpen, cust]) => {
    if (!isOpen) return
    errorMessage.value = ''
    if (cust) {
      form.first_name = cust.first_name
      form.last_name = cust.last_name
      form.middle_name = cust.middle_name || ''
      form.gender = cust.gender
      form.email = cust.email || ''
      form.contact_number = cust.contact_number
      form.zone_id = cust.zone_id
      form.address = cust.address
      form.account_number = cust.account_number
      form.meter_number = cust.active_meter?.meter_number || ''
      form.installation_date = cust.installation_date
      form.status = cust.status
      form.is_senior_citizen = cust.is_senior_citizen
      form.notes = cust.notes || ''
    } else {
      form.first_name = ''
      form.last_name = ''
      form.middle_name = ''
      form.gender = 'Prefer not to say'
      form.email = ''
      form.contact_number = ''
      form.zone_id = props.zones[0]?.id || ''
      form.address = ''
      form.account_number = ''
      form.meter_number = ''
      form.installation_date = dayjs().format('YYYY-MM-DD')
      form.status = 'active'
      form.is_senior_citizen = false
      form.notes = ''
      if (form.zone_id) {
        handleGenerateAccount()
      }
    }
  },
  { immediate: true },
)

async function handleGenerateAccount() {
  if (!form.zone_id) return
  generatingAcc.value = true
  try {
    form.account_number = await generateNextAccountNumber(form.zone_id)
  } catch (err: unknown) {
    toast.error('Failed to generate account number', err instanceof Error ? err.message : undefined)
  } finally {
    generatingAcc.value = false
  }
}

async function handleSubmit() {
  errorMessage.value = ''
  if (!form.first_name.trim() || !form.last_name.trim() || !form.zone_id || !form.account_number.trim() || !form.address.trim() || !form.contact_number.trim()) {
    errorMessage.value = 'Please fill in all required customer, address, and account fields.'
    return
  }

  saving.value = true
  try {
    const saved = props.customer
      ? await updateCustomer(props.customer.id, { ...form })
      : await createCustomer({ ...form })
    toast.success(
      props.customer ? 'Customer updated' : 'Customer registered',
      `${saved.first_name} ${saved.last_name} (${saved.account_number})`,
    )
    emit('saved', saved)
    emit('close')
  } catch (err: unknown) {
    errorMessage.value = err instanceof Error ? err.message : 'Failed to save customer.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/50 p-4 backdrop-blur-xs"
    >
      <div class="my-8 w-full max-w-2xl rounded-xl bg-white p-6 shadow-xl">
        <div class="flex items-center justify-between border-b border-slate-200 pb-3">
          <h3 class="text-lg font-bold text-slate-900">
            {{ customer ? 'Edit Customer Account' : 'Register New Customer' }}
          </h3>
          <button
            type="button"
            class="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
            @click="emit('close')"
          >
            <X class="h-5 w-5" />
          </button>
        </div>

        <div
          v-if="errorMessage"
          class="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700"
        >
          {{ errorMessage }}
        </div>

        <form class="mt-4 space-y-5" @submit.prevent="handleSubmit">
          <!-- Personal Information -->
          <div>
            <h4 class="text-xs font-bold uppercase tracking-wider text-blue-700">
              Personal Information
            </h4>
            <div class="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label class="block text-xs font-medium text-slate-700">First Name *</label>
                <input
                  v-model="form.first_name"
                  type="text"
                  required
                  class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label class="block text-xs font-medium text-slate-700">Middle Name</label>
                <input
                  v-model="form.middle_name"
                  type="text"
                  class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label class="block text-xs font-medium text-slate-700">Last Name *</label>
                <input
                  v-model="form.last_name"
                  type="text"
                  required
                  class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label class="block text-xs font-medium text-slate-700">Gender</label>
                <select
                  v-model="form.gender"
                  class="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                >
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                  <option value="Other">Other</option>
                  <option value="Prefer not to say">Prefer not to say</option>
                </select>
              </div>
              <div>
                <label class="block text-xs font-medium text-slate-700">Email Address</label>
                <input
                  v-model="form.email"
                  type="email"
                  class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label class="block text-xs font-medium text-slate-700">Contact Number *</label>
                <input
                  v-model="form.contact_number"
                  type="text"
                  required
                  placeholder="0917..."
                  class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>
          </div>

          <!-- Address Information -->
          <div>
            <h4 class="text-xs font-bold uppercase tracking-wider text-blue-700">
              Address Information
            </h4>
            <div class="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label class="block text-xs font-medium text-slate-700">Zone / Area *</label>
                <select
                  v-model="form.zone_id"
                  required
                  class="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                >
                  <option value="" disabled>Select Zone</option>
                  <option v-for="z in zones" :key="z.id" :value="z.id">
                    {{ z.area_name }} ({{ z.area_code }})
                  </option>
                </select>
              </div>
              <div class="sm:col-span-2">
                <label class="block text-xs font-medium text-slate-700">Complete Address *</label>
                <input
                  v-model="form.address"
                  type="text"
                  required
                  placeholder="House/Lot No., Street, Barangay"
                  class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>
          </div>

          <!-- Account Information -->
          <div>
            <h4 class="text-xs font-bold uppercase tracking-wider text-blue-700">
              Account Information
            </h4>
            <div class="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label class="block text-xs font-medium text-slate-700">Account Number *</label>
                <div class="mt-1 flex gap-1.5">
                  <input
                    v-model="form.account_number"
                    type="text"
                    required
                    placeholder="AWC-GL-0001"
                    class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    title="Auto-generate Account Number"
                    :disabled="!form.zone_id || generatingAcc"
                    class="rounded-lg border border-slate-300 px-2.5 text-slate-600 hover:bg-slate-50"
                    @click="handleGenerateAccount"
                  >
                    <Wand2 class="h-4 w-4" />
                  </button>
                </div>
              </div>
              <div>
                <label class="block text-xs font-medium text-slate-700">Meter Number</label>
                <input
                  v-model="form.meter_number"
                  type="text"
                  placeholder="MTR-GL-1001"
                  class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label class="block text-xs font-medium text-slate-700">Installation Date</label>
                <input
                  v-model="form.installation_date"
                  type="date"
                  required
                  class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label class="block text-xs font-medium text-slate-700">Account Status</label>
                <select
                  v-model="form.status"
                  class="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
              <div>
                <label class="block text-xs font-medium text-slate-700">Is Senior Citizen?</label>
                <select
                  v-model="form.is_senior_citizen"
                  class="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                >
                  <option :value="false">No</option>
                  <option :value="true">Yes</option>
                </select>
              </div>
              <div>
                <label class="block text-xs font-medium text-slate-700">Notes</label>
                <input
                  v-model="form.notes"
                  type="text"
                  placeholder="Optional remarks"
                  class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div class="flex justify-end gap-3 border-t border-slate-200 pt-4">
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
              class="rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {{ saving ? 'Saving...' : customer ? 'Update Customer' : 'Save Customer' }}
            </button>
          </div>
        </form>
      </div>
    </div>
  </Teleport>
</template>
