-- ============================================================================
-- ABEJO WATER CORP. (AWC) MANAGEMENT SYSTEM
-- reset_data.sql — Wipe all operational/sample data for a fresh production start
-- Keeps: company_settings, billing_settings, and existing staff/admin accounts.
-- ============================================================================

BEGIN;

TRUNCATE TABLE
  public.payment_allocations,
  public.payments,
  public.invoice_items,
  public.additional_fees,
  public.invoices,
  public.meter_readings,
  public.meters,
  public.customers,
  public.billing_periods,
  -- public.zones,
  public.csv_import_logs,
  public.audit_logs,
  public.notifications
RESTART IDENTITY CASCADE;

COMMIT;

-- ============================================================================
-- OPTIONAL: Uncomment below ONLY if you also want to delete ALL user accounts
-- and re-register a brand-new admin user from the Login screen.
-- ============================================================================
-- DELETE FROM public.profiles;
-- DELETE FROM auth.users;
