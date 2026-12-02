import { defineStore } from 'pinia'
import { ref } from 'vue'
import { supabase, isSupabaseConfigured } from '@/lib/supabase'
import type { BillingSettings, CompanySettings } from '@/types/database'

const DEFAULT_COMPANY: CompanySettings = {
  id: '',
  company_name: `ABEJO WATER'S CORP.`,
  company_address: 'GOV. CUENCO AVE., BANILAD (BESIDE WOODRIDGE SCHOOL)',
  company_phone: 'TELE NO. 412-2994',
  company_email: '',
  payment_instructions:
    'Please present this Statement of Account when paying at authorized AWC payment centers or indicate your Account Number.',
  accepted_payment_channels: 'AWC Banilad Main Office • M. Lhuillier • GCash • Bank Transfer',
  billing_reminders:
    'Pay on or before the due date to avoid late payment penalties and service interruption.',
  maintenance_mode: false,
  maintenance_message:
    'AWC Management System is currently undergoing scheduled maintenance. Please check back shortly.',
  updated_by: null,
  created_at: '',
  updated_at: '',
}

const DEFAULT_BILLING: BillingSettings = {
  id: '',
  vat_rate: 12,
  senior_discount_type: 'percentage',
  senior_discount_value: 5,
  early_payment_discount_type: 'percentage',
  early_payment_discount_value: 0,
  early_payment_days_before_due: 5,
  overdue_penalty_type: 'percentage',
  overdue_penalty_value: 10,
  allow_combined_discounts: false,
  anomaly_high_multiplier: 2.5,
  anomaly_min_threshold: 50,
  updated_by: null,
  created_at: '',
  updated_at: '',
}

export const useSettingsStore = defineStore('settings', () => {
  const company = ref<CompanySettings>({ ...DEFAULT_COMPANY })
  const billing = ref<BillingSettings>({ ...DEFAULT_BILLING })
  const maintenanceStatus = ref<{
    maintenance_mode: boolean
    maintenance_message: string
    company_name: string
  }>({
    maintenance_mode: false,
    maintenance_message: DEFAULT_COMPANY.maintenance_message,
    company_name: DEFAULT_COMPANY.company_name,
  })
  const loaded = ref(false)
  const loading = ref(false)

  async function fetchMaintenanceStatus() {
    if (!isSupabaseConfigured) return maintenanceStatus.value
    const { data, error } = await supabase.rpc('get_maintenance_status')
    if (!error && Array.isArray(data) && data.length > 0) {
      maintenanceStatus.value = data[0]
    }
    return maintenanceStatus.value
  }

  async function fetchAll() {
    if (!isSupabaseConfigured) return
    loading.value = true
    try {
      const [compRes, billRes] = await Promise.all([
        supabase.from('company_settings').select('*').order('created_at').limit(1).maybeSingle(),
        supabase.from('billing_settings').select('*').order('created_at').limit(1).maybeSingle(),
      ])

      if (compRes.data) {
        company.value = compRes.data as CompanySettings
        maintenanceStatus.value = {
          maintenance_mode: compRes.data.maintenance_mode,
          maintenance_message: compRes.data.maintenance_message,
          company_name: compRes.data.company_name,
        }
      }
      if (billRes.data) {
        billing.value = billRes.data as BillingSettings
      }
      loaded.value = true
    } finally {
      loading.value = false
    }
  }

  async function saveCompanySettings(payload: Partial<CompanySettings>) {
    if (!company.value.id) {
      const { data, error } = await supabase
        .from('company_settings')
        .insert(payload)
        .select()
        .single()
      if (error) throw error
      company.value = data as CompanySettings
    } else {
      const { data, error } = await supabase
        .from('company_settings')
        .update(payload)
        .eq('id', company.value.id)
        .select()
        .single()
      if (error) throw error
      company.value = data as CompanySettings
    }
    maintenanceStatus.value = {
      maintenance_mode: company.value.maintenance_mode,
      maintenance_message: company.value.maintenance_message,
      company_name: company.value.company_name,
    }
    return company.value
  }

  async function saveBillingSettings(payload: Partial<BillingSettings>) {
    if (!billing.value.id) {
      const { data, error } = await supabase
        .from('billing_settings')
        .insert(payload)
        .select()
        .single()
      if (error) throw error
      billing.value = data as BillingSettings
    } else {
      const { data, error } = await supabase
        .from('billing_settings')
        .update(payload)
        .eq('id', billing.value.id)
        .select()
        .single()
      if (error) throw error
      billing.value = data as BillingSettings
    }
    return billing.value
  }

  return {
    company,
    billing,
    maintenanceStatus,
    loaded,
    loading,
    fetchMaintenanceStatus,
    fetchAll,
    saveCompanySettings,
    saveBillingSettings,
  }
})
