-- ============================================================================
-- ABEJO WATER CORP. (AWC) MANAGEMENT SYSTEM
-- 002_rls_and_security.sql — Row Level Security Policies & Role Helpers
-- ============================================================================

-- Helper: Check if current authenticated user has an active staff or admin profile
CREATE OR REPLACE FUNCTION public.is_active_staff()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid()
      AND is_active = TRUE
      AND role IN ('admin', 'staff')
  );
$$;

-- Helper: Check if current authenticated user is an active admin
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid()
      AND is_active = TRUE
      AND role = 'admin'
  );
$$;

-- Safe public RPC to check maintenance status even before login
CREATE OR REPLACE FUNCTION public.get_maintenance_status()
RETURNS TABLE (
  maintenance_mode BOOLEAN,
  maintenance_message TEXT,
  company_name TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT maintenance_mode, maintenance_message, company_name
  FROM public.company_settings
  ORDER BY created_at ASC
  LIMIT 1;
$$;

-- Enable RLS on all tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.zones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meter_readings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.additional_fees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csv_import_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- PROFILES
-- ----------------------------------------------------------------------------
CREATE POLICY "Users can view own profile or staff can view all"
  ON public.profiles FOR SELECT
  USING (auth.uid() = id OR public.is_active_staff());

CREATE POLICY "Users can update own basic profile without changing role"
  ON public.profiles FOR UPDATE
  USING (auth.uid() = id)
  WITH CHECK (
    auth.uid() = id
    AND role = (SELECT p.role FROM public.profiles p WHERE p.id = auth.uid())
    AND is_active = (SELECT p.is_active FROM public.profiles p WHERE p.id = auth.uid())
  );

CREATE POLICY "Admins can manage all profiles"
  ON public.profiles FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ----------------------------------------------------------------------------
-- ZONES
-- ----------------------------------------------------------------------------
CREATE POLICY "Active staff can view zones"
  ON public.zones FOR SELECT
  USING (public.is_active_staff());

CREATE POLICY "Active staff can insert and update zones"
  ON public.zones FOR INSERT
  WITH CHECK (public.is_active_staff());

CREATE POLICY "Active staff can update zones"
  ON public.zones FOR UPDATE
  USING (public.is_active_staff())
  WITH CHECK (public.is_active_staff());

CREATE POLICY "Only admins can delete zones"
  ON public.zones FOR DELETE
  USING (public.is_admin());

-- ----------------------------------------------------------------------------
-- CUSTOMERS & METERS
-- ----------------------------------------------------------------------------
CREATE POLICY "Active staff can manage customers"
  ON public.customers FOR ALL
  USING (public.is_active_staff())
  WITH CHECK (public.is_active_staff());

CREATE POLICY "Active staff can manage meters"
  ON public.meters FOR ALL
  USING (public.is_active_staff())
  WITH CHECK (public.is_active_staff());

-- ----------------------------------------------------------------------------
-- BILLING PERIODS & METER READINGS
-- ----------------------------------------------------------------------------
CREATE POLICY "Active staff can view billing periods"
  ON public.billing_periods FOR SELECT
  USING (public.is_active_staff());

CREATE POLICY "Active staff can insert billing periods"
  ON public.billing_periods FOR INSERT
  WITH CHECK (public.is_active_staff());

CREATE POLICY "Admins can update or delete billing periods"
  ON public.billing_periods FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Active staff can manage meter readings"
  ON public.meter_readings FOR ALL
  USING (public.is_active_staff())
  WITH CHECK (public.is_active_staff());

-- ----------------------------------------------------------------------------
-- INVOICES, INVOICE ITEMS, ADDITIONAL FEES
-- ----------------------------------------------------------------------------
CREATE POLICY "Active staff can view invoices"
  ON public.invoices FOR SELECT
  USING (public.is_active_staff());

CREATE POLICY "Active staff can create invoices"
  ON public.invoices FOR INSERT
  WITH CHECK (public.is_active_staff());

CREATE POLICY "Admins can update invoices"
  ON public.invoices FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Active staff can view invoice items"
  ON public.invoice_items FOR SELECT
  USING (public.is_active_staff());

CREATE POLICY "Active staff can insert invoice items"
  ON public.invoice_items FOR INSERT
  WITH CHECK (public.is_active_staff());

CREATE POLICY "Active staff can manage additional fees"
  ON public.additional_fees FOR ALL
  USING (public.is_active_staff())
  WITH CHECK (public.is_active_staff());

-- ----------------------------------------------------------------------------
-- PAYMENTS & PAYMENT ALLOCATIONS
-- ----------------------------------------------------------------------------
CREATE POLICY "Active staff can view payments"
  ON public.payments FOR SELECT
  USING (public.is_active_staff());

CREATE POLICY "Active staff can insert payments"
  ON public.payments FOR INSERT
  WITH CHECK (public.is_active_staff());

CREATE POLICY "Admins can update payments"
  ON public.payments FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Active staff can view payment allocations"
  ON public.payment_allocations FOR SELECT
  USING (public.is_active_staff());

CREATE POLICY "Active staff can insert payment allocations"
  ON public.payment_allocations FOR INSERT
  WITH CHECK (public.is_active_staff());

-- ----------------------------------------------------------------------------
-- SETTINGS (Admin-only writes)
-- ----------------------------------------------------------------------------
CREATE POLICY "Active staff can read billing settings"
  ON public.billing_settings FOR SELECT
  USING (public.is_active_staff());

CREATE POLICY "Only admins can modify billing settings"
  ON public.billing_settings FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Active staff can read company settings"
  ON public.company_settings FOR SELECT
  USING (public.is_active_staff());

CREATE POLICY "Only admins can modify company settings"
  ON public.company_settings FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ----------------------------------------------------------------------------
-- CSV IMPORT LOGS, AUDIT LOGS, NOTIFICATIONS
-- ----------------------------------------------------------------------------
CREATE POLICY "Active staff can view and insert csv import logs"
  ON public.csv_import_logs FOR SELECT
  USING (public.is_active_staff());

CREATE POLICY "Active staff can insert csv import logs"
  ON public.csv_import_logs FOR INSERT
  WITH CHECK (public.is_active_staff());

CREATE POLICY "Active staff can view audit logs"
  ON public.audit_logs FOR SELECT
  USING (public.is_active_staff());

CREATE POLICY "Authenticated system can append audit logs"
  ON public.audit_logs FOR INSERT
  WITH CHECK (public.is_active_staff());

CREATE POLICY "Active staff can read relevant notifications"
  ON public.notifications FOR SELECT
  USING (public.is_active_staff() AND (user_id IS NULL OR user_id = auth.uid()));

CREATE POLICY "Active staff can update own notifications"
  ON public.notifications FOR UPDATE
  USING (public.is_active_staff() AND (user_id IS NULL OR user_id = auth.uid()));

CREATE POLICY "Active staff can insert notifications"
  ON public.notifications FOR INSERT
  WITH CHECK (public.is_active_staff());

-- ----------------------------------------------------------------------------
-- SCHEMA & ROLE GRANTS
-- ----------------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_maintenance_status() TO anon, authenticated;
