-- ============================================================================
-- ABEJO WATER CORP. (AWC) MANAGEMENT SYSTEM
-- 001_initial_schema.sql — Normalized Tables, Constraints, and Indexes
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. PROFILES (links to auth.users)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('admin', 'staff')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 2. ZONES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.zones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  area_name TEXT NOT NULL,
  area_code TEXT NOT NULL UNIQUE,
  rate_per_unit NUMERIC(12, 2) NOT NULL CHECK (rate_per_unit >= 0),
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_zones_area_name ON public.zones(area_name);

-- ----------------------------------------------------------------------------
-- 3. CUSTOMERS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  zone_id UUID NOT NULL REFERENCES public.zones(id) ON DELETE RESTRICT,
  account_number TEXT NOT NULL UNIQUE,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  middle_name TEXT DEFAULT '',
  gender TEXT NOT NULL DEFAULT 'Prefer not to say' CHECK (gender IN ('Male', 'Female', 'Other', 'Prefer not to say')),
  email TEXT DEFAULT '',
  contact_number TEXT NOT NULL,
  address TEXT NOT NULL,
  installation_date DATE NOT NULL DEFAULT CURRENT_DATE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
  is_senior_citizen BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_customers_zone_id ON public.customers(zone_id);
CREATE INDEX IF NOT EXISTS idx_customers_status ON public.customers(status);
CREATE INDEX IF NOT EXISTS idx_customers_name ON public.customers(last_name, first_name);

-- ----------------------------------------------------------------------------
-- 4. METERS (historical meter records per customer)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.meters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  meter_number TEXT NOT NULL,
  installed_at DATE NOT NULL DEFAULT CURRENT_DATE,
  removed_at DATE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  initial_reading NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (initial_reading >= 0),
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enforce unique active meter number across system, and at most one active meter per customer
CREATE UNIQUE INDEX IF NOT EXISTS uq_meters_active_number
  ON public.meters(meter_number) WHERE is_active = TRUE;

CREATE UNIQUE INDEX IF NOT EXISTS uq_meters_active_customer
  ON public.meters(customer_id) WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS idx_meters_customer_id ON public.meters(customer_id);

-- ----------------------------------------------------------------------------
-- 5. BILLING PERIODS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.billing_periods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  label TEXT NOT NULL,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  due_date DATE NOT NULL,
  is_closed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_billing_period_dates CHECK (period_end >= period_start),
  CONSTRAINT uq_billing_periods_range UNIQUE (period_start, period_end)
);

CREATE INDEX IF NOT EXISTS idx_billing_periods_dates ON public.billing_periods(period_start DESC, period_end DESC);

-- ----------------------------------------------------------------------------
-- 6. METER READINGS (with preserved historical revisions)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.meter_readings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  meter_id UUID REFERENCES public.meters(id) ON DELETE SET NULL,
  billing_period_id UUID NOT NULL REFERENCES public.billing_periods(id) ON DELETE RESTRICT,
  reading_date DATE NOT NULL,
  previous_reading NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (previous_reading >= 0),
  current_reading NUMERIC(12, 2) NOT NULL CHECK (current_reading >= 0),
  consumption NUMERIC(12, 2) NOT NULL,
  is_rollover_or_replacement BOOLEAN NOT NULL DEFAULT FALSE,
  is_flagged BOOLEAN NOT NULL DEFAULT FALSE,
  flag_reason TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'flagged')),
  submitted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  verified_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  verified_at TIMESTAMPTZ,
  correction_note TEXT DEFAULT '',
  previous_version_id UUID REFERENCES public.meter_readings(id) ON DELETE SET NULL,
  is_current BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_non_negative_consumption CHECK (consumption >= 0 OR is_rollover_or_replacement = TRUE)
);

-- Enforce unique current reading per customer per billing period while preserving historical revisions
CREATE UNIQUE INDEX IF NOT EXISTS uq_meter_readings_active_customer_period
  ON public.meter_readings(customer_id, billing_period_id)
  WHERE is_current = TRUE;

CREATE INDEX IF NOT EXISTS idx_meter_readings_customer ON public.meter_readings(customer_id);
CREATE INDEX IF NOT EXISTS idx_meter_readings_period ON public.meter_readings(billing_period_id);
CREATE INDEX IF NOT EXISTS idx_meter_readings_status ON public.meter_readings(status) WHERE is_current = TRUE;

-- ----------------------------------------------------------------------------
-- 7. INVOICES (immutable historical snapshots)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number TEXT NOT NULL UNIQUE,
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  billing_period_id UUID NOT NULL REFERENCES public.billing_periods(id) ON DELETE RESTRICT,
  meter_reading_id UUID REFERENCES public.meter_readings(id) ON DELETE RESTRICT,
  zone_id UUID NOT NULL REFERENCES public.zones(id) ON DELETE RESTRICT,
  -- Snapshot fields preserve history even if customer, zone, or settings change
  customer_name_snapshot TEXT NOT NULL,
  account_number_snapshot TEXT NOT NULL,
  meter_number_snapshot TEXT NOT NULL DEFAULT '',
  address_snapshot TEXT NOT NULL DEFAULT '',
  zone_name_snapshot TEXT NOT NULL,
  rate_per_unit_snapshot NUMERIC(12, 2) NOT NULL,
  previous_reading NUMERIC(12, 2) NOT NULL,
  present_reading NUMERIC(12, 2) NOT NULL,
  consumption NUMERIC(12, 2) NOT NULL,
  water_charge NUMERIC(12, 2) NOT NULL CHECK (water_charge >= 0),
  vat_rate_snapshot NUMERIC(5, 2) NOT NULL DEFAULT 12.00,
  vat_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (vat_amount >= 0),
  additional_fees_total NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (additional_fees_total >= 0),
  senior_discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (senior_discount_amount >= 0),
  early_payment_discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (early_payment_discount_amount >= 0),
  penalty_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (penalty_amount >= 0),
  adjustments_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  total_amount_due NUMERIC(12, 2) NOT NULL CHECK (total_amount_due >= 0),
  amount_paid NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (amount_paid >= 0),
  balance_due NUMERIC(12, 2) NOT NULL CHECK (balance_due >= 0),
  status TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid', 'partially_paid', 'paid', 'overdue', 'void')),
  date_printed DATE NOT NULL DEFAULT CURRENT_DATE,
  due_date DATE NOT NULL,
  is_finalized BOOLEAN NOT NULL DEFAULT TRUE,
  remarks TEXT DEFAULT '',
  generated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_invoices_customer_period_active
  ON public.invoices(customer_id, billing_period_id)
  WHERE status <> 'void';

CREATE INDEX IF NOT EXISTS idx_invoices_customer ON public.invoices(customer_id);
CREATE INDEX IF NOT EXISTS idx_invoices_period ON public.invoices(billing_period_id);
CREATE INDEX IF NOT EXISTS idx_invoices_zone ON public.invoices(zone_id);
CREATE INDEX IF NOT EXISTS idx_invoices_status ON public.invoices(status);
CREATE INDEX IF NOT EXISTS idx_invoices_due_date ON public.invoices(due_date);

-- ----------------------------------------------------------------------------
-- 8. INVOICE ITEMS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.invoice_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id UUID NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL CHECK (
    item_type IN ('water_charge', 'vat', 'additional_fee', 'senior_discount', 'early_discount', 'penalty', 'adjustment')
  ),
  description TEXT NOT NULL,
  quantity NUMERIC(12, 2) NOT NULL DEFAULT 1,
  unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
  amount NUMERIC(12, 2) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice_id ON public.invoice_items(invoice_id);

-- ----------------------------------------------------------------------------
-- 9. ADDITIONAL FEES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.additional_fees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  billing_period_id UUID NOT NULL REFERENCES public.billing_periods(id) ON DELETE RESTRICT,
  invoice_id UUID REFERENCES public.invoices(id) ON DELETE SET NULL,
  description TEXT NOT NULL,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'applied', 'waived')),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_additional_fees_customer_period ON public.additional_fees(customer_id, billing_period_id);

-- ----------------------------------------------------------------------------
-- 10. PAYMENTS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  invoice_id UUID REFERENCES public.invoices(id) ON DELETE RESTRICT,
  receipt_number TEXT NOT NULL UNIQUE,
  reference_number TEXT DEFAULT '',
  amount_paid NUMERIC(12, 2) NOT NULL CHECK (amount_paid > 0),
  payment_method TEXT NOT NULL CHECK (
    payment_method IN ('Cash', 'M. Lhuillier', 'GCash', 'Bank Transfer', 'Other')
  ),
  date_paid DATE NOT NULL DEFAULT CURRENT_DATE,
  payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (
    payment_status IN ('pending', 'confirmed', 'rejected', 'void')
  ),
  received_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  verified_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  verified_at TIMESTAMPTZ,
  remarks TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Prevent duplicate confirmed payment reference numbers
CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_confirmed_reference
  ON public.payments(LOWER(TRIM(reference_number)))
  WHERE payment_status = 'confirmed' AND reference_number IS NOT NULL AND TRIM(reference_number) <> '';

CREATE INDEX IF NOT EXISTS idx_payments_customer ON public.payments(customer_id);
CREATE INDEX IF NOT EXISTS idx_payments_invoice ON public.payments(invoice_id);
CREATE INDEX IF NOT EXISTS idx_payments_date_paid ON public.payments(date_paid);
CREATE INDEX IF NOT EXISTS idx_payments_status ON public.payments(payment_status);

-- ----------------------------------------------------------------------------
-- 11. PAYMENT ALLOCATIONS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payment_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL REFERENCES public.payments(id) ON DELETE CASCADE,
  invoice_id UUID NOT NULL REFERENCES public.invoices(id) ON DELETE RESTRICT,
  allocated_amount NUMERIC(12, 2) NOT NULL CHECK (allocated_amount > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_payment_allocation_pair UNIQUE (payment_id, invoice_id)
);

CREATE INDEX IF NOT EXISTS idx_payment_allocations_invoice ON public.payment_allocations(invoice_id);

-- ----------------------------------------------------------------------------
-- 12. BILLING SETTINGS (singleton config row)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.billing_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vat_rate NUMERIC(5, 2) NOT NULL DEFAULT 12.00 CHECK (vat_rate >= 0 AND vat_rate <= 100),
  senior_discount_type TEXT NOT NULL DEFAULT 'percentage' CHECK (senior_discount_type IN ('percentage', 'fixed')),
  senior_discount_value NUMERIC(12, 2) NOT NULL DEFAULT 5.00 CHECK (senior_discount_value >= 0),
  early_payment_discount_type TEXT NOT NULL DEFAULT 'percentage' CHECK (early_payment_discount_type IN ('percentage', 'fixed')),
  early_payment_discount_value NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (early_payment_discount_value >= 0),
  early_payment_days_before_due INTEGER NOT NULL DEFAULT 5 CHECK (early_payment_days_before_due >= 0),
  overdue_penalty_type TEXT NOT NULL DEFAULT 'percentage' CHECK (overdue_penalty_type IN ('percentage', 'fixed')),
  overdue_penalty_value NUMERIC(12, 2) NOT NULL DEFAULT 10.00 CHECK (overdue_penalty_value >= 0),
  allow_combined_discounts BOOLEAN NOT NULL DEFAULT FALSE,
  anomaly_high_multiplier NUMERIC(5, 2) NOT NULL DEFAULT 2.50 CHECK (anomaly_high_multiplier > 1),
  anomaly_min_threshold NUMERIC(12, 2) NOT NULL DEFAULT 50.00 CHECK (anomaly_min_threshold >= 0),
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 13. COMPANY SETTINGS (singleton config + maintenance mode)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.company_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_name TEXT NOT NULL DEFAULT 'ABEJO WATER CORP.',
  company_address TEXT NOT NULL DEFAULT 'GOV. CUENCO AVE., BANILAD (BESIDE WOODRIDGE SCHOOL)',
  company_phone TEXT NOT NULL DEFAULT 'TELE NO. 412-2994',
  company_email TEXT DEFAULT '',
  payment_instructions TEXT NOT NULL DEFAULT 'Please present this Statement of Account when paying at authorized AWC payment centers or via GCash / M. Lhuillier / Bank Transfer.',
  accepted_payment_channels TEXT NOT NULL DEFAULT 'AWC Main Office (Banilad) • M. Lhuillier • GCash • Bank Transfer',
  billing_reminders TEXT NOT NULL DEFAULT 'Pay on or before the due date to avoid late payment penalties and service disconnection.',
  maintenance_mode BOOLEAN NOT NULL DEFAULT FALSE,
  maintenance_message TEXT NOT NULL DEFAULT 'AWC Management System is currently undergoing scheduled maintenance. Please check back shortly.',
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 14. CSV IMPORT LOGS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.csv_import_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  billing_period_id UUID REFERENCES public.billing_periods(id) ON DELETE SET NULL,
  file_name TEXT NOT NULL,
  total_rows INTEGER NOT NULL DEFAULT 0,
  successful_rows INTEGER NOT NULL DEFAULT 0,
  failed_rows INTEGER NOT NULL DEFAULT 0,
  duplicate_rows INTEGER NOT NULL DEFAULT 0,
  flagged_rows INTEGER NOT NULL DEFAULT 0,
  error_report JSONB NOT NULL DEFAULT '[]'::jsonb,
  error_report_path TEXT DEFAULT '',
  imported_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 15. AUDIT LOGS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_email TEXT DEFAULT '',
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  old_values JSONB,
  new_values JSONB,
  metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON public.audit_logs(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs(created_at DESC);

-- ----------------------------------------------------------------------------
-- 16. NOTIFICATIONS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'error', 'success')),
  category TEXT NOT NULL DEFAULT 'system',
  entity_type TEXT DEFAULT '',
  entity_id TEXT DEFAULT '',
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_unread ON public.notifications(is_read, created_at DESC);
