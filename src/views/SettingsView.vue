<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { Building2, Percent, Wrench, Save, RotateCcw, ShieldAlert } from 'lucide-vue-next'
import { useAuthStore } from '@/stores/auth'
import { useSettingsStore } from '@/stores/settings'
import { useToastStore } from '@/stores/toast'
import type { DiscountCalcType } from '@/types/database'

const auth = useAuthStore()
const settings = useSettingsStore()
const toast = useToastStore()

const savingCompany = ref(false)
const savingBilling = ref(false)
const savingMaintenance = ref(false)

const companyForm = reactive({
  company_name: '',
  company_address: '',
  company_phone: '',
  company_email: '',
  payment_instructions: '',
  accepted_payment_channels: '',
  billing_reminders: '',
})

const billingForm = reactive({
  vat_rate: 12,
  senior_discount_type: 'percentage' as DiscountCalcType,
  senior_discount_value: 5,
  early_payment_discount_type: 'percentage' as DiscountCalcType,
  early_payment_discount_value: 0,
  early_payment_days_before_due: 5,
  overdue_penalty_type: 'percentage' as DiscountCalcType,
  overdue_penalty_value: 10,
  anomaly_high_multiplier: 2.5,
  anomaly_min_threshold: 50,
})

const maintenanceForm = reactive({
  maintenance_mode: false,
  maintenance_message: '',
})

function syncFormsFromStore() {
  companyForm.company_name = settings.company.company_name
  companyForm.company_address = settings.company.company_address
  companyForm.company_phone = settings.company.company_phone
  companyForm.company_email = settings.company.company_email || ''
  companyForm.payment_instructions = settings.company.payment_instructions
  companyForm.accepted_payment_channels = settings.company.accepted_payment_channels
  companyForm.billing_reminders = settings.company.billing_reminders

  billingForm.vat_rate = Number(settings.billing.vat_rate)
  billingForm.senior_discount_type = settings.billing.senior_discount_type
  billingForm.senior_discount_value = Number(settings.billing.senior_discount_value)
  billingForm.early_payment_discount_type = settings.billing.early_payment_discount_type
  billingForm.early_payment_discount_value = Number(settings.billing.early_payment_discount_value)
  billingForm.early_payment_days_before_due = Number(settings.billing.early_payment_days_before_due)
  billingForm.overdue_penalty_type = settings.billing.overdue_penalty_type
  billingForm.overdue_penalty_value = Number(settings.billing.overdue_penalty_value)
  billingForm.anomaly_high_multiplier = Number(settings.billing.anomaly_high_multiplier)
  billingForm.anomaly_min_threshold = Number(settings.billing.anomaly_min_threshold)

  maintenanceForm.maintenance_mode = settings.company.maintenance_mode
  maintenanceForm.maintenance_message = settings.company.maintenance_message
}

async function handleSaveCompany() {
  savingCompany.value = true
  try {
    await settings.saveCompanySettings({
      ...companyForm,
      updated_by: auth.user?.id ?? null,
    })
    toast.success('Company information updated')
  } catch (err: unknown) {
    toast.error('Failed to save company settings', err instanceof Error ? err.message : undefined)
  } finally {
    savingCompany.value = false
  }
}

async function handleSaveBilling() {
  savingBilling.value = true
  try {
    await settings.saveBillingSettings({
      ...billingForm,
      allow_combined_discounts: false,
      updated_by: auth.user?.id ?? null,
    })
    toast.success('Discounts & penalties updated')
  } catch (err: unknown) {
    toast.error('Failed to save billing settings', err instanceof Error ? err.message : undefined)
  } finally {
    savingBilling.value = false
  }
}

async function handleSaveMaintenance() {
  savingMaintenance.value = true
  try {
    await settings.saveCompanySettings({
      maintenance_mode: maintenanceForm.maintenance_mode,
      maintenance_message: maintenanceForm.maintenance_message,
      updated_by: auth.user?.id ?? null,
    })
    toast.success(
      maintenanceForm.maintenance_mode ? 'Maintenance mode enabled' : 'Maintenance mode disabled',
    )
  } catch (err: unknown) {
    toast.error('Failed to update maintenance mode', err instanceof Error ? err.message : undefined)
  } finally {
    savingMaintenance.value = false
  }
}

onMounted(async () => {
  await settings.fetchAll()
  syncFormsFromStore()
})
</script>

<template>
  <div class="space-y-6">
    <div
      v-if="!auth.isAdmin"
      class="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800"
    >
      <ShieldAlert class="h-5 w-5 shrink-0" />
      <span>
        You are signed in as staff. Viewing settings is allowed, but only authorized administrators can modify billing rules, company info, or maintenance mode.
      </span>
    </div>

    <!-- 13.1 Company Information -->
    <form class="rounded-xl bg-white p-6 shadow-xs ring-1 ring-slate-200" @submit.prevent="handleSaveCompany">
      <div class="flex items-center gap-2 border-b border-slate-100 pb-3">
        <Building2 class="h-5 w-5 text-blue-600" />
        <div>
          <h2 class="text-base font-bold text-slate-900">Company Information</h2>
          <p class="text-xs text-slate-500">Appears on Statements of Account and Official Receipts.</p>
        </div>
      </div>

      <div class="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label class="block text-xs font-semibold text-slate-700">Company Name *</label>
          <input
            v-model="companyForm.company_name"
            type="text"
            required
            :disabled="!auth.isAdmin"
            class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
          />
        </div>
        <div>
          <label class="block text-xs font-semibold text-slate-700">Company Phone Number *</label>
          <input
            v-model="companyForm.company_phone"
            type="text"
            required
            :disabled="!auth.isAdmin"
            class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
          />
        </div>
        <div>
          <label class="block text-xs font-semibold text-slate-700">Company Address *</label>
          <input
            v-model="companyForm.company_address"
            type="text"
            required
            :disabled="!auth.isAdmin"
            class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
          />
        </div>
        <div>
          <label class="block text-xs font-semibold text-slate-700">Company Email (Optional)</label>
          <input
            v-model="companyForm.company_email"
            type="email"
            :disabled="!auth.isAdmin"
            class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
          />
        </div>
        <div class="sm:col-span-2">
          <label class="block text-xs font-semibold text-slate-700">Accepted Payment Channels</label>
          <input
            v-model="companyForm.accepted_payment_channels"
            type="text"
            :disabled="!auth.isAdmin"
            class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
          />
        </div>
        <div class="sm:col-span-2">
          <label class="block text-xs font-semibold text-slate-700">Payment Instructions</label>
          <textarea
            v-model="companyForm.payment_instructions"
            rows="2"
            :disabled="!auth.isAdmin"
            class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
          />
        </div>
        <div class="sm:col-span-2">
          <label class="block text-xs font-semibold text-slate-700">Billing Reminders</label>
          <textarea
            v-model="companyForm.billing_reminders"
            rows="2"
            :disabled="!auth.isAdmin"
            class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
          />
        </div>
      </div>

      <div v-if="auth.isAdmin" class="mt-4 flex justify-end gap-3">
        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          @click="syncFormsFromStore"
        >
          <RotateCcw class="h-4 w-4" /> Reset Changes
        </button>
        <button
          type="submit"
          :disabled="savingCompany"
          class="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
        >
          <Save class="h-4 w-4" /> {{ savingCompany ? 'Saving...' : 'Save Changes' }}
        </button>
      </div>
    </form>

    <!-- 13.2 Discounts and Penalties -->
    <form class="rounded-xl bg-white p-6 shadow-xs ring-1 ring-slate-200" @submit.prevent="handleSaveBilling">
      <div class="flex items-center gap-2 border-b border-slate-100 pb-3">
        <Percent class="h-5 w-5 text-blue-600" />
        <div>
          <h2 class="text-base font-bold text-slate-900">Discounts, VAT & Penalties</h2>
          <p class="text-xs text-slate-500">
            Discounts do not automatically combine or double-apply. Historical invoices retain their original snapshot rates.
          </p>
        </div>
      </div>

      <div class="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div>
          <label class="block text-xs font-semibold text-slate-700">VAT Rate (%)</label>
          <input
            v-model.number="billingForm.vat_rate"
            type="number"
            step="0.01"
            min="0"
            max="100"
            :disabled="!auth.isAdmin"
            class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
          />
        </div>
        <div>
          <label class="block text-xs font-semibold text-slate-700">Senior Citizen Discount Type</label>
          <select
            v-model="billingForm.senior_discount_type"
            :disabled="!auth.isAdmin"
            class="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-50"
          >
            <option value="percentage">Percentage (%)</option>
            <option value="fixed">Fixed Amount (₱)</option>
          </select>
        </div>
        <div>
          <label class="block text-xs font-semibold text-slate-700">Senior Citizen Discount Value</label>
          <input
            v-model.number="billingForm.senior_discount_value"
            type="number"
            step="0.01"
            min="0"
            :disabled="!auth.isAdmin"
            class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
          />
        </div>

        <div>
          <label class="block text-xs font-semibold text-slate-700">Early Payment Discount Type</label>
          <select
            v-model="billingForm.early_payment_discount_type"
            :disabled="!auth.isAdmin"
            class="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-50"
          >
            <option value="percentage">Percentage (%)</option>
            <option value="fixed">Fixed Amount (₱)</option>
          </select>
        </div>
        <div>
          <label class="block text-xs font-semibold text-slate-700">Early Payment Discount Value</label>
          <input
            v-model.number="billingForm.early_payment_discount_value"
            type="number"
            step="0.01"
            min="0"
            :disabled="!auth.isAdmin"
            class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
          />
        </div>
        <div>
          <label class="block text-xs font-semibold text-slate-700">Early Cutoff (Days Before Due)</label>
          <input
            v-model.number="billingForm.early_payment_days_before_due"
            type="number"
            min="0"
            :disabled="!auth.isAdmin"
            class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
          />
        </div>

        <div>
          <label class="block text-xs font-semibold text-slate-700">Overdue Penalty Type</label>
          <select
            v-model="billingForm.overdue_penalty_type"
            :disabled="!auth.isAdmin"
            class="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-50"
          >
            <option value="percentage">Percentage (%)</option>
            <option value="fixed">Fixed Amount (₱)</option>
          </select>
        </div>
        <div>
          <label class="block text-xs font-semibold text-slate-700">Overdue Penalty Value</label>
          <input
            v-model.number="billingForm.overdue_penalty_value"
            type="number"
            step="0.01"
            min="0"
            :disabled="!auth.isAdmin"
            class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
          />
        </div>
        <div>
          <label class="block text-xs font-semibold text-slate-700">Anomaly Spike Multiplier (x)</label>
          <input
            v-model.number="billingForm.anomaly_high_multiplier"
            type="number"
            step="0.1"
            min="1.1"
            :disabled="!auth.isAdmin"
            class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
          />
        </div>
      </div>

      <div v-if="auth.isAdmin" class="mt-4 flex justify-end gap-3">
        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          @click="syncFormsFromStore"
        >
          <RotateCcw class="h-4 w-4" /> Reset Changes
        </button>
        <button
          type="submit"
          :disabled="savingBilling"
          class="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
        >
          <Save class="h-4 w-4" /> {{ savingBilling ? 'Saving...' : 'Save Changes' }}
        </button>
      </div>
    </form>

    <!-- 13.3 Maintenance Mode -->
    <form class="rounded-xl bg-white p-6 shadow-xs ring-1 ring-slate-200" @submit.prevent="handleSaveMaintenance">
      <div class="flex items-center justify-between border-b border-slate-100 pb-3">
        <div class="flex items-center gap-2">
          <Wrench class="h-5 w-5 text-amber-600" />
          <div>
            <h2 class="text-base font-bold text-slate-900">Maintenance Mode</h2>
            <p class="text-xs text-slate-500">
              Restricts non-administrator access and displays a maintenance notice across sessions.
            </p>
          </div>
        </div>
        <label class="inline-flex cursor-pointer items-center gap-2">
          <input
            v-model="maintenanceForm.maintenance_mode"
            type="checkbox"
            :disabled="!auth.isAdmin"
            class="h-4 w-4 rounded text-amber-600"
          />
          <span class="text-xs font-semibold" :class="maintenanceForm.maintenance_mode ? 'text-amber-700' : 'text-slate-600'">
            {{ maintenanceForm.maintenance_mode ? 'Enabled' : 'Disabled' }}
          </span>
        </label>
      </div>

      <div class="mt-4">
        <label class="block text-xs font-semibold text-slate-700">Maintenance Message</label>
        <textarea
          v-model="maintenanceForm.maintenance_message"
          rows="2"
          :disabled="!auth.isAdmin"
          class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
        />
      </div>

      <div v-if="auth.isAdmin" class="mt-4 flex justify-end">
        <button
          type="submit"
          :disabled="savingMaintenance"
          class="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700"
        >
          <Save class="h-4 w-4" /> {{ savingMaintenance ? 'Updating...' : 'Save Maintenance Setting' }}
        </button>
      </div>
    </form>
  </div>
</template>
