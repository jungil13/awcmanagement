export type UserRole = 'admin' | 'staff'
export type CustomerStatus = 'active' | 'inactive' | 'archived'
export type GenderType = 'Male' | 'Female' | 'Other' | 'Prefer not to say'
export type ReadingStatus = 'pending' | 'verified' | 'flagged'
export type InvoiceStatus = 'unpaid' | 'partially_paid' | 'paid' | 'overdue' | 'void'
export type FeeStatus = 'pending' | 'applied' | 'waived'
export type PaymentMethod = 'Cash' | 'M. Lhuillier' | 'GCash' | 'Bank Transfer' | 'Other'
export type PaymentStatus = 'pending' | 'confirmed' | 'rejected' | 'void'
export type DiscountCalcType = 'percentage' | 'fixed'

export interface Profile {
  id: string
  full_name: string
  email: string
  role: UserRole
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface Zone {
  id: string
  area_name: string
  area_code: string
  rate_per_unit: number
  is_archived: boolean
  created_at: string
  updated_at: string
  customer_count?: number
}

export interface Customer {
  id: string
  zone_id: string
  account_number: string
  first_name: string
  last_name: string
  middle_name: string
  gender: GenderType
  email: string
  contact_number: string
  address: string
  installation_date: string
  status: CustomerStatus
  is_senior_citizen: boolean
  notes: string
  created_at: string
  updated_at: string
  zone?: Zone
  active_meter?: Meter | null
}

export interface Meter {
  id: string
  customer_id: string
  meter_number: string
  installed_at: string
  removed_at: string | null
  is_active: boolean
  initial_reading: number
  notes: string
  created_at: string
  updated_at: string
}

export interface BillingPeriod {
  id: string
  label: string
  period_start: string
  period_end: string
  due_date: string
  is_closed: boolean
  created_at: string
  updated_at: string
}

export interface MeterReading {
  id: string
  customer_id: string
  meter_id: string | null
  billing_period_id: string
  reading_date: string
  previous_reading: number
  current_reading: number
  consumption: number
  is_rollover_or_replacement: boolean
  is_flagged: boolean
  flag_reason: string
  status: ReadingStatus
  submitted_by: string | null
  submitted_at: string
  verified_by: string | null
  verified_at: string | null
  correction_note: string
  previous_version_id: string | null
  is_current: boolean
  created_at: string
  updated_at: string
  billing_period?: BillingPeriod
  submitted_profile?: Pick<Profile, 'full_name' | 'email'> | null
}

export interface Invoice {
  id: string
  invoice_number: string
  customer_id: string
  billing_period_id: string
  meter_reading_id: string | null
  zone_id: string
  customer_name_snapshot: string
  account_number_snapshot: string
  meter_number_snapshot: string
  address_snapshot: string
  zone_name_snapshot: string
  rate_per_unit_snapshot: number
  previous_reading: number
  present_reading: number
  consumption: number
  water_charge: number
  vat_rate_snapshot: number
  vat_amount: number
  additional_fees_total: number
  senior_discount_amount: number
  early_payment_discount_amount: number
  penalty_amount: number
  adjustments_amount: number
  total_amount_due: number
  amount_paid: number
  balance_due: number
  status: InvoiceStatus
  date_printed: string
  due_date: string
  is_finalized: boolean
  remarks: string
  generated_by: string | null
  created_at: string
  updated_at: string
  billing_period?: BillingPeriod
  customer?: Customer
  items?: InvoiceItem[]
}

export interface InvoiceItem {
  id: string
  invoice_id: string
  item_type:
    | 'water_charge'
    | 'vat'
    | 'additional_fee'
    | 'senior_discount'
    | 'early_discount'
    | 'penalty'
    | 'adjustment'
  description: string
  quantity: number
  unit_price: number
  amount: number
  created_at: string
}

export interface AdditionalFee {
  id: string
  customer_id: string
  billing_period_id: string
  invoice_id: string | null
  description: string
  amount: number
  status: FeeStatus
  created_by: string | null
  created_at: string
  updated_at: string
  billing_period?: BillingPeriod
}

export interface Payment {
  id: string
  customer_id: string
  invoice_id: string | null
  receipt_number: string
  reference_number: string
  amount_paid: number
  payment_method: PaymentMethod
  date_paid: string
  payment_status: PaymentStatus
  received_by: string | null
  verified_by: string | null
  verified_at: string | null
  remarks: string
  created_at: string
  updated_at: string
  customer?: Customer
  invoice?: Invoice
  received_profile?: Pick<Profile, 'full_name' | 'email'> | null
  verified_profile?: Pick<Profile, 'full_name' | 'email'> | null
}

export interface BillingSettings {
  id: string
  vat_rate: number
  senior_discount_type: DiscountCalcType
  senior_discount_value: number
  early_payment_discount_type: DiscountCalcType
  early_payment_discount_value: number
  early_payment_days_before_due: number
  overdue_penalty_type: DiscountCalcType
  overdue_penalty_value: number
  allow_combined_discounts: boolean
  anomaly_high_multiplier: number
  anomaly_min_threshold: number
  updated_by: string | null
  created_at: string
  updated_at: string
}

export interface CompanySettings {
  id: string
  company_name: string
  company_address: string
  company_phone: string
  company_email: string
  payment_instructions: string
  accepted_payment_channels: string
  billing_reminders: string
  maintenance_mode: boolean
  maintenance_message: string
  updated_by: string | null
  created_at: string
  updated_at: string
}

export interface NotificationItem {
  id: string
  user_id: string | null
  title: string
  message: string
  severity: 'info' | 'warning' | 'error' | 'success'
  category: string
  entity_type: string
  entity_id: string
  is_read: boolean
  created_at: string
}

export interface AuditLog {
  id: string
  actor_id: string | null
  actor_email: string
  action: string
  entity_type: string
  entity_id: string
  old_values: Record<string, unknown> | null
  new_values: Record<string, unknown> | null
  created_at: string
}

export interface BulkBillingResult {
  generated_count: number
  missing_readings: number
  flagged_accounts: number
  existing_bills: number
  failed_records: number
  details: Array<{
    account_number: string
    customer_name: string
    outcome: 'missing_reading' | 'flagged_reading' | 'existing_bill' | 'failed'
    reason: string
  }>
}
