-- ============================================================================
-- ABEJO WATER CORP. (AWC) MANAGEMENT SYSTEM
-- 003_functions_and_triggers.sql — Business Logic, Audit Triggers & RPCs
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. GENERIC UPDATED_AT TRIGGER
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'profiles', 'zones', 'customers', 'meters', 'billing_periods',
    'meter_readings', 'invoices', 'additional_fees', 'payments',
    'billing_settings', 'company_settings'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I', t, t);
    EXECUTE format('CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()', t, t);
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 2. AUTH USER -> PROFILE SYNC (First user becomes admin, others staff)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_count INTEGER;
  v_role TEXT;
BEGIN
  SELECT COUNT(*) INTO v_user_count FROM public.profiles;
  v_role := CASE WHEN v_user_count = 0 THEN 'admin' ELSE 'staff' END;

  INSERT INTO public.profiles (id, full_name, email, role, is_active)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
    NEW.email,
    v_role,
    TRUE
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 3. PREVENT DELETING ZONE WITH CUSTOMERS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prevent_zone_delete_with_customers()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.customers WHERE zone_id = OLD.id AND status <> 'archived') THEN
    RAISE EXCEPTION 'Cannot delete zone "%" because it still has active or inactive customer accounts. Reassign or archive them first.', OLD.area_name;
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_zone_delete ON public.zones;
CREATE TRIGGER trg_prevent_zone_delete
  BEFORE DELETE ON public.zones
  FOR EACH ROW EXECUTE FUNCTION public.prevent_zone_delete_with_customers();

-- ----------------------------------------------------------------------------
-- 4. AUDIT TRAIL TRIGGER FOR FINANCIAL & CONFIG TABLES
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_audit_log()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID;
  v_actor_email TEXT;
  v_entity_id TEXT;
BEGIN
  v_actor_id := auth.uid();
  SELECT email INTO v_actor_email FROM public.profiles WHERE id = v_actor_id;

  IF TG_OP = 'DELETE' THEN
    v_entity_id := OLD.id::TEXT;
    INSERT INTO public.audit_logs (actor_id, actor_email, action, entity_type, entity_id, old_values)
    VALUES (v_actor_id, COALESCE(v_actor_email, 'system'), TG_OP, TG_TABLE_NAME, v_entity_id, to_jsonb(OLD));
    RETURN OLD;
  ELSIF TG_OP = 'UPDATE' THEN
    v_entity_id := NEW.id::TEXT;
    INSERT INTO public.audit_logs (actor_id, actor_email, action, entity_type, entity_id, old_values, new_values)
    VALUES (v_actor_id, COALESCE(v_actor_email, 'system'), TG_OP, TG_TABLE_NAME, v_entity_id, to_jsonb(OLD), to_jsonb(NEW));
    RETURN NEW;
  ELSE
    v_entity_id := NEW.id::TEXT;
    INSERT INTO public.audit_logs (actor_id, actor_email, action, entity_type, entity_id, new_values)
    VALUES (v_actor_id, COALESCE(v_actor_email, 'system'), TG_OP, TG_TABLE_NAME, v_entity_id, to_jsonb(NEW));
    RETURN NEW;
  END IF;
END;
$$;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'zones', 'invoices', 'additional_fees', 'payments',
    'billing_settings', 'company_settings', 'meter_readings'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_audit ON public.%I', t, t);
    EXECUTE format('CREATE TRIGGER trg_%I_audit AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.record_audit_log()', t, t);
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 5. AUTOMATICALLY RECALCULATE INVOICE BALANCE & STATUS ON PAYMENT CHANGES
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.recalculate_invoice_balance(p_invoice_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inv RECORD;
  v_paid NUMERIC(12, 2);
  v_balance NUMERIC(12, 2);
  v_new_status TEXT;
BEGIN
  SELECT * INTO v_inv FROM public.invoices WHERE id = p_invoice_id FOR UPDATE;
  IF NOT FOUND OR v_inv.status = 'void' THEN
    RETURN;
  END IF;

  SELECT COALESCE(SUM(pa.allocated_amount), 0)::NUMERIC(12, 2)
  INTO v_paid
  FROM public.payment_allocations pa
  JOIN public.payments p ON p.id = pa.payment_id
  WHERE pa.invoice_id = p_invoice_id
    AND p.payment_status = 'confirmed';

  v_balance := GREATEST(0, v_inv.total_amount_due - v_paid);

  IF v_balance = 0 AND v_inv.total_amount_due >= 0 THEN
    v_new_status := 'paid';
  ELSIF v_paid > 0 AND v_balance > 0 THEN
    v_new_status := 'partially_paid';
  ELSIF v_inv.due_date < CURRENT_DATE THEN
    v_new_status := 'overdue';
  ELSE
    v_new_status := 'unpaid';
  END IF;

  UPDATE public.invoices
  SET amount_paid = v_paid,
      balance_due = v_balance,
      status = v_new_status
  WHERE id = p_invoice_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_sync_invoice_on_allocation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.recalculate_invoice_balance(OLD.invoice_id);
    RETURN OLD;
  ELSE
    PERFORM public.recalculate_invoice_balance(NEW.invoice_id);
    RETURN NEW;
  END IF;
END;
$$;

DROP TRIGGER IF EXISTS trg_payment_allocations_sync ON public.payment_allocations;
CREATE TRIGGER trg_payment_allocations_sync
  AFTER INSERT OR UPDATE OR DELETE ON public.payment_allocations
  FOR EACH ROW EXECUTE FUNCTION public.trg_sync_invoice_on_allocation();

CREATE OR REPLACE FUNCTION public.trg_sync_invoice_on_payment_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_alloc RECORD;
BEGIN
  IF OLD.payment_status IS DISTINCT FROM NEW.payment_status THEN
    FOR v_alloc IN SELECT invoice_id FROM public.payment_allocations WHERE payment_id = NEW.id
    LOOP
      PERFORM public.recalculate_invoice_balance(v_alloc.invoice_id);
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_payments_status_sync ON public.payments;
CREATE TRIGGER trg_payments_status_sync
  AFTER UPDATE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.trg_sync_invoice_on_payment_status();

-- ----------------------------------------------------------------------------
-- 6. GENERATE UNIQUE ACCOUNT NUMBER HELPER
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.generate_account_number(p_zone_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_code TEXT;
  v_seq INTEGER;
  v_candidate TEXT;
BEGIN
  SELECT UPPER(area_code) INTO v_code FROM public.zones WHERE id = p_zone_id;
  v_code := COALESCE(v_code, 'AWC');

  SELECT COALESCE(COUNT(*), 0) + 1 INTO v_seq FROM public.customers WHERE zone_id = p_zone_id;
  LOOP
    v_candidate := format('AWC-%s-%s', v_code, lpad(v_seq::TEXT, 4, '0'));
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.customers WHERE account_number = v_candidate);
    v_seq := v_seq + 1;
  END LOOP;

  RETURN v_candidate;
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. PRESERVE HISTORICAL METER READINGS ON CORRECTION
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.correct_meter_reading(
  p_reading_id UUID,
  p_new_current_reading NUMERIC,
  p_reading_date DATE,
  p_correction_note TEXT,
  p_is_rollover BOOLEAN DEFAULT FALSE
)
RETURNS public.meter_readings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old public.meter_readings;
  v_new public.meter_readings;
  v_consumption NUMERIC(12, 2);
  v_settings public.billing_settings;
  v_avg NUMERIC(12, 2);
  v_flagged BOOLEAN := FALSE;
  v_flag_reason TEXT := '';
  v_status TEXT := 'verified';
BEGIN
  IF NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT * INTO v_old FROM public.meter_readings WHERE id = p_reading_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Meter reading not found';
  END IF;

  IF EXISTS (SELECT 1 FROM public.invoices WHERE meter_reading_id = p_reading_id AND status <> 'void') THEN
    RAISE EXCEPTION 'Cannot edit a meter reading that already has an active invoice.';
  END IF;

  v_consumption := p_new_current_reading - v_old.previous_reading;
  IF v_consumption < 0 AND NOT p_is_rollover THEN
    RAISE EXCEPTION 'Consumption cannot be negative unless meter replacement/rollover is documented.';
  END IF;
  IF p_is_rollover AND v_consumption < 0 THEN
    v_consumption := p_new_current_reading;
    v_flagged := TRUE;
    v_flag_reason := 'Meter rollover or replacement documented — review required.';
    v_status := 'flagged';
  END IF;

  SELECT * INTO v_settings FROM public.billing_settings LIMIT 1;
  SELECT AVG(consumption) INTO v_avg
  FROM public.meter_readings
  WHERE customer_id = v_old.customer_id AND is_current = TRUE AND id <> p_reading_id;

  IF NOT v_flagged AND v_settings.id IS NOT NULL AND v_avg IS NOT NULL AND v_avg > 0 THEN
    IF v_consumption > (v_avg * v_settings.anomaly_high_multiplier) AND v_consumption > v_settings.anomaly_min_threshold THEN
      v_flagged := TRUE;
      v_flag_reason := format('Unusual consumption spike (%s m³ vs avg %s m³).', ROUND(v_consumption, 2), ROUND(v_avg, 2));
      v_status := 'flagged';
    END IF;
  END IF;

  -- Mark previous record historical
  UPDATE public.meter_readings SET is_current = FALSE WHERE id = p_reading_id;

  -- Insert new current revision
  INSERT INTO public.meter_readings (
    customer_id, meter_id, billing_period_id, reading_date,
    previous_reading, current_reading, consumption,
    is_rollover_or_replacement, is_flagged, flag_reason, status,
    submitted_by, submitted_at, verified_by, verified_at,
    correction_note, previous_version_id, is_current
  ) VALUES (
    v_old.customer_id, v_old.meter_id, v_old.billing_period_id, p_reading_date,
    v_old.previous_reading, p_new_current_reading, v_consumption,
    p_is_rollover, v_flagged, v_flag_reason, v_status,
    auth.uid(), NOW(),
    CASE WHEN v_status = 'verified' THEN auth.uid() ELSE NULL END,
    CASE WHEN v_status = 'verified' THEN NOW() ELSE NULL END,
    COALESCE(p_correction_note, 'Corrected reading'),
    v_old.id, TRUE
  )
  RETURNING * INTO v_new;

  RETURN v_new;
END;
$$;

-- ----------------------------------------------------------------------------
-- 8. GENERATE INVOICE FOR CUSTOMER (Atomic & Rule-Compliant)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.generate_invoice_for_customer(
  p_customer_id UUID,
  p_billing_period_id UUID,
  p_due_date DATE DEFAULT NULL,
  p_remarks TEXT DEFAULT ''
)
RETURNS public.invoices
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_customer public.customers;
  v_zone public.zones;
  v_meter public.meters;
  v_period public.billing_periods;
  v_reading public.meter_readings;
  v_settings public.billing_settings;
  v_invoice public.invoices;
  v_water_charge NUMERIC(12, 2);
  v_vat_amount NUMERIC(12, 2);
  v_fees_total NUMERIC(12, 2);
  v_senior_disc NUMERIC(12, 2) := 0;
  v_early_disc NUMERIC(12, 2) := 0;
  v_penalty NUMERIC(12, 2) := 0;
  v_total_due NUMERIC(12, 2);
  v_due_date DATE;
  v_inv_num TEXT;
  v_seq INTEGER;
  v_fee RECORD;
BEGIN
  IF NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  -- Prevent duplicate active invoice for customer + period
  IF EXISTS (
    SELECT 1 FROM public.invoices
    WHERE customer_id = p_customer_id
      AND billing_period_id = p_billing_period_id
      AND status <> 'void'
  ) THEN
    RAISE EXCEPTION 'An invoice already exists for this customer and billing period.';
  END IF;

  SELECT * INTO v_customer FROM public.customers WHERE id = p_customer_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Customer not found.'; END IF;
  IF v_customer.status <> 'active' THEN
    RAISE EXCEPTION 'Cannot generate invoice for inactive or archived customer (%).', v_customer.account_number;
  END IF;

  SELECT * INTO v_zone FROM public.zones WHERE id = v_customer.zone_id;
  SELECT * INTO v_meter FROM public.meters WHERE customer_id = p_customer_id AND is_active = TRUE LIMIT 1;
  SELECT * INTO v_period FROM public.billing_periods WHERE id = p_billing_period_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Billing period not found.'; END IF;

  SELECT * INTO v_reading
  FROM public.meter_readings
  WHERE customer_id = p_customer_id
    AND billing_period_id = p_billing_period_id
    AND is_current = TRUE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No meter reading found for this billing period.';
  END IF;

  IF v_reading.status = 'flagged' OR v_reading.is_flagged = TRUE THEN
    RAISE EXCEPTION 'Flagged meter reading must be reviewed and verified before invoice generation.';
  END IF;

  IF v_reading.status <> 'verified' THEN
    RAISE EXCEPTION 'Only verified meter readings can be billed.';
  END IF;

  SELECT * INTO v_settings FROM public.billing_settings ORDER BY created_at ASC LIMIT 1;

  v_due_date := COALESCE(p_due_date, v_period.due_date);
  v_water_charge := ROUND(GREATEST(0, v_reading.consumption) * v_zone.rate_per_unit, 2);
  v_vat_amount := ROUND(v_water_charge * (COALESCE(v_settings.vat_rate, 12.00) / 100.0), 2);

  SELECT COALESCE(SUM(amount), 0)::NUMERIC(12, 2)
  INTO v_fees_total
  FROM public.additional_fees
  WHERE customer_id = p_customer_id
    AND billing_period_id = p_billing_period_id
    AND status = 'pending';

  -- Non-combining discount rules: Senior Citizen takes precedence if eligible
  IF v_customer.is_senior_citizen AND COALESCE(v_settings.senior_discount_value, 0) > 0 THEN
    IF v_settings.senior_discount_type = 'percentage' THEN
      v_senior_disc := ROUND(v_water_charge * (v_settings.senior_discount_value / 100.0), 2);
    ELSE
      v_senior_disc := LEAST(v_water_charge, v_settings.senior_discount_value);
    END IF;
  END IF;

  -- Never double-apply discounts
  IF v_senior_disc = 0 AND COALESCE(v_settings.early_payment_discount_value, 0) > 0 THEN
    IF CURRENT_DATE <= (v_due_date - COALESCE(v_settings.early_payment_days_before_due, 0)) THEN
      IF v_settings.early_payment_discount_type = 'percentage' THEN
        v_early_disc := ROUND(v_water_charge * (v_settings.early_payment_discount_value / 100.0), 2);
      ELSE
        v_early_disc := LEAST(v_water_charge, v_settings.early_payment_discount_value);
      END IF;
    END IF;
  END IF;

  -- Overdue penalty if generated past due date
  IF CURRENT_DATE > v_due_date AND COALESCE(v_settings.overdue_penalty_value, 0) > 0 THEN
    IF COALESCE(v_settings.overdue_penalty_type, 'percentage') = 'percentage' THEN
      v_penalty := ROUND(v_water_charge * (v_settings.overdue_penalty_value / 100.0), 2);
    ELSE
      v_penalty := ROUND(v_settings.overdue_penalty_value, 2);
    END IF;
  END IF;

  v_total_due := GREATEST(0, ROUND(v_water_charge + v_vat_amount + v_fees_total + v_penalty - v_senior_disc - v_early_disc, 2));

  SELECT COALESCE(COUNT(*), 0) + 1 INTO v_seq FROM public.invoices;
  LOOP
    v_inv_num := format('INV-%s-%s', to_char(v_period.period_start, 'YYYYMM'), lpad(v_seq::TEXT, 5, '0'));
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.invoices WHERE invoice_number = v_inv_num);
    v_seq := v_seq + 1;
  END LOOP;

  INSERT INTO public.invoices (
    invoice_number, customer_id, billing_period_id, meter_reading_id, zone_id,
    customer_name_snapshot, account_number_snapshot, meter_number_snapshot, address_snapshot,
    zone_name_snapshot, rate_per_unit_snapshot,
    previous_reading, present_reading, consumption,
    water_charge, vat_rate_snapshot, vat_amount, additional_fees_total,
    senior_discount_amount, early_payment_discount_amount, penalty_amount, adjustments_amount,
    total_amount_due, amount_paid, balance_due, status,
    date_printed, due_date, is_finalized, remarks, generated_by
  ) VALUES (
    v_inv_num, p_customer_id, p_billing_period_id, v_reading.id, v_zone.id,
    TRIM(concat_ws(' ', v_customer.first_name, NULLIF(v_customer.middle_name, ''), v_customer.last_name)),
    v_customer.account_number, COALESCE(v_meter.meter_number, ''), v_customer.address,
    v_zone.area_name, v_zone.rate_per_unit,
    v_reading.previous_reading, v_reading.current_reading, v_reading.consumption,
    v_water_charge, COALESCE(v_settings.vat_rate, 12.00), v_vat_amount, v_fees_total,
    v_senior_disc, v_early_disc, v_penalty, 0,
    v_total_due, 0, v_total_due,
    CASE WHEN v_total_due = 0 THEN 'paid' WHEN v_due_date < CURRENT_DATE THEN 'overdue' ELSE 'unpaid' END,
    CURRENT_DATE, v_due_date, TRUE, COALESCE(p_remarks, ''), auth.uid()
  )
  RETURNING * INTO v_invoice;

  -- Line items
  INSERT INTO public.invoice_items (invoice_id, item_type, description, quantity, unit_price, amount)
  VALUES (v_invoice.id, 'water_charge', format('Water Consumption (%s m³ @ ₱%s)', v_reading.consumption, v_zone.rate_per_unit), v_reading.consumption, v_zone.rate_per_unit, v_water_charge);

  IF v_vat_amount > 0 THEN
    INSERT INTO public.invoice_items (invoice_id, item_type, description, quantity, unit_price, amount)
    VALUES (v_invoice.id, 'vat', format('VAT (%s%%)', COALESCE(v_settings.vat_rate, 12.00)), 1, v_vat_amount, v_vat_amount);
  END IF;

  IF v_senior_disc > 0 THEN
    INSERT INTO public.invoice_items (invoice_id, item_type, description, quantity, unit_price, amount)
    VALUES (v_invoice.id, 'senior_discount', 'Senior Citizen Discount', 1, -v_senior_disc, -v_senior_disc);
  END IF;

  IF v_early_disc > 0 THEN
    INSERT INTO public.invoice_items (invoice_id, item_type, description, quantity, unit_price, amount)
    VALUES (v_invoice.id, 'early_discount', 'Early Payment Discount', 1, -v_early_disc, -v_early_disc);
  END IF;

  IF v_penalty > 0 THEN
    INSERT INTO public.invoice_items (invoice_id, item_type, description, quantity, unit_price, amount)
    VALUES (v_invoice.id, 'penalty', 'Late Payment Penalty', 1, v_penalty, v_penalty);
  END IF;

  FOR v_fee IN
    SELECT * FROM public.additional_fees
    WHERE customer_id = p_customer_id AND billing_period_id = p_billing_period_id AND status = 'pending'
  LOOP
    INSERT INTO public.invoice_items (invoice_id, item_type, description, quantity, unit_price, amount)
    VALUES (v_invoice.id, 'additional_fee', v_fee.description, 1, v_fee.amount, v_fee.amount);

    UPDATE public.additional_fees
    SET status = 'applied', invoice_id = v_invoice.id
    WHERE id = v_fee.id;
  END LOOP;

  RETURN v_invoice;
END;
$$;

-- ----------------------------------------------------------------------------
-- 9. BULK GENERATE INVOICES (Resumable & Categorized)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.bulk_generate_invoices(
  p_zone_id UUID,
  p_billing_period_id UUID,
  p_due_date DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cust RECORD;
  v_reading public.meter_readings;
  v_generated INTEGER := 0;
  v_skipped_missing INTEGER := 0;
  v_skipped_flagged INTEGER := 0;
  v_skipped_existing INTEGER := 0;
  v_failed_count INTEGER := 0;
  v_details JSONB := '[]'::jsonb;
  v_inv public.invoices;
BEGIN
  IF NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  FOR v_cust IN
    SELECT id, account_number, first_name, last_name
    FROM public.customers
    WHERE status = 'active'
      AND (p_zone_id IS NULL OR zone_id = p_zone_id)
    ORDER BY account_number
  LOOP
    -- Check existing invoice
    IF EXISTS (
      SELECT 1 FROM public.invoices
      WHERE customer_id = v_cust.id
        AND billing_period_id = p_billing_period_id
        AND status <> 'void'
    ) THEN
      v_skipped_existing := v_skipped_existing + 1;
      v_details := v_details || jsonb_build_object(
        'account_number', v_cust.account_number,
        'customer_name', v_cust.first_name || ' ' || v_cust.last_name,
        'outcome', 'existing_bill',
        'reason', 'Invoice already generated for this period.'
      );
      CONTINUE;
    END IF;

    -- Check meter reading
    SELECT * INTO v_reading
    FROM public.meter_readings
    WHERE customer_id = v_cust.id
      AND billing_period_id = p_billing_period_id
      AND is_current = TRUE;

    IF NOT FOUND THEN
      v_skipped_missing := v_skipped_missing + 1;
      v_details := v_details || jsonb_build_object(
        'account_number', v_cust.account_number,
        'customer_name', v_cust.first_name || ' ' || v_cust.last_name,
        'outcome', 'missing_reading',
        'reason', 'No meter reading submitted for billing period.'
      );
      CONTINUE;
    END IF;

    IF v_reading.is_flagged OR v_reading.status = 'flagged' OR v_reading.status <> 'verified' THEN
      v_skipped_flagged := v_skipped_flagged + 1;
      v_details := v_details || jsonb_build_object(
        'account_number', v_cust.account_number,
        'customer_name', v_cust.first_name || ' ' || v_cust.last_name,
        'outcome', 'flagged_reading',
        'reason', COALESCE(NULLIF(v_reading.flag_reason, ''), 'Reading not yet verified.')
      );
      CONTINUE;
    END IF;

    BEGIN
      v_inv := public.generate_invoice_for_customer(v_cust.id, p_billing_period_id, p_due_date, '');
      v_generated := v_generated + 1;
    EXCEPTION WHEN OTHERS THEN
      v_failed_count := v_failed_count + 1;
      v_details := v_details || jsonb_build_object(
        'account_number', v_cust.account_number,
        'customer_name', v_cust.first_name || ' ' || v_cust.last_name,
        'outcome', 'failed',
        'reason', SQLERRM
      );
    END;
  END LOOP;

  INSERT INTO public.notifications (title, message, severity, category)
  VALUES (
    'Bulk Billing Completed',
    format('Generated %s invoice(s). Skipped: %s missing, %s flagged, %s existing, %s failed.',
      v_generated, v_skipped_missing, v_skipped_flagged, v_skipped_existing, v_failed_count),
    CASE WHEN v_failed_count > 0 THEN 'warning' ELSE 'success' END,
    'billing'
  );

  RETURN jsonb_build_object(
    'generated_count', v_generated,
    'missing_readings', v_skipped_missing,
    'flagged_accounts', v_skipped_flagged,
    'existing_bills', v_skipped_existing,
    'failed_records', v_failed_count,
    'details', v_details
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 10. RECORD & CONFIRM PAYMENT (Atomic, Duplicate Ref Guard, Auto Balance)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_payment(
  p_customer_id UUID,
  p_invoice_id UUID,
  p_amount_paid NUMERIC,
  p_payment_method TEXT,
  p_reference_number TEXT,
  p_date_paid DATE DEFAULT CURRENT_DATE,
  p_remarks TEXT DEFAULT '',
  p_confirm_immediately BOOLEAN DEFAULT FALSE
)
RETURNS public.payments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_invoice public.invoices;
  v_payment public.payments;
  v_receipt TEXT;
  v_seq INTEGER;
  v_ref TEXT := NULLIF(TRIM(COALESCE(p_reference_number, '')), '');
  v_status TEXT;
  v_can_confirm BOOLEAN := FALSE;
BEGIN
  IF NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF p_amount_paid <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero.';
  END IF;

  SELECT * INTO v_invoice FROM public.invoices WHERE id = p_invoice_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invoice not found.'; END IF;
  IF v_invoice.status = 'void' THEN RAISE EXCEPTION 'Cannot pay a voided invoice.'; END IF;
  IF p_amount_paid > v_invoice.balance_due THEN
    RAISE EXCEPTION 'Payment amount (₱%) exceeds remaining balance (₱%).', p_amount_paid, v_invoice.balance_due;
  END IF;

  -- Check duplicate confirmed reference
  IF v_ref IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.payments
    WHERE payment_status = 'confirmed' AND LOWER(TRIM(reference_number)) = LOWER(v_ref)
  ) THEN
    RAISE EXCEPTION 'Reference number "%" has already been used for a confirmed payment.', v_ref;
  END IF;

  v_can_confirm := p_confirm_immediately AND public.is_active_staff();
  v_status := CASE WHEN v_can_confirm THEN 'confirmed' ELSE 'pending' END;

  SELECT COALESCE(COUNT(*), 0) + 1 INTO v_seq FROM public.payments;
  LOOP
    v_receipt := format('OR-%s-%s', to_char(CURRENT_DATE, 'YYYYMM'), lpad(v_seq::TEXT, 5, '0'));
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.payments WHERE receipt_number = v_receipt);
    v_seq := v_seq + 1;
  END LOOP;

  INSERT INTO public.payments (
    customer_id, invoice_id, receipt_number, reference_number,
    amount_paid, payment_method, date_paid, payment_status,
    received_by, verified_by, verified_at, remarks
  ) VALUES (
    p_customer_id, p_invoice_id, v_receipt, COALESCE(v_ref, ''),
    p_amount_paid, p_payment_method, p_date_paid, v_status,
    auth.uid(),
    CASE WHEN v_status = 'confirmed' THEN auth.uid() ELSE NULL END,
    CASE WHEN v_status = 'confirmed' THEN NOW() ELSE NULL END,
    COALESCE(p_remarks, '')
  )
  RETURNING * INTO v_payment;

  INSERT INTO public.payment_allocations (payment_id, invoice_id, allocated_amount)
  VALUES (v_payment.id, p_invoice_id, p_amount_paid);

  IF v_status = 'confirmed' THEN
    PERFORM public.recalculate_invoice_balance(p_invoice_id);
  END IF;

  RETURN v_payment;
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_payment_status(
  p_payment_id UUID,
  p_new_status TEXT
)
RETURNS public.payments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pay public.payments;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only administrators can verify, reject, or void payments.';
  END IF;

  IF p_new_status NOT IN ('confirmed', 'rejected', 'void') THEN
    RAISE EXCEPTION 'Invalid payment status.';
  END IF;

  SELECT * INTO v_pay FROM public.payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment not found.'; END IF;

  IF p_new_status = 'confirmed' AND NULLIF(TRIM(v_pay.reference_number), '') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM public.payments
      WHERE id <> p_payment_id
        AND payment_status = 'confirmed'
        AND LOWER(TRIM(reference_number)) = LOWER(TRIM(v_pay.reference_number))
    ) THEN
      RAISE EXCEPTION 'Duplicate confirmed payment reference number "%".', v_pay.reference_number;
    END IF;
  END IF;

  UPDATE public.payments
  SET payment_status = p_new_status,
      verified_by = auth.uid(),
      verified_at = NOW()
  WHERE id = p_payment_id
  RETURNING * INTO v_pay;

  RETURN v_pay;
END;
$$;
