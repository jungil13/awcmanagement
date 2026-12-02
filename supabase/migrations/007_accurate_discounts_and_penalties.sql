-- ============================================================================
-- 007_accurate_discounts_and_penalties.sql
-- Ensures generate_invoice_for_customer accurately computes Senior Citizen
-- Discount, Early Payment Discount (non-combining), VAT, Additional Fees,
-- and Late Payment Penalty when past due.
-- ============================================================================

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
    IF COALESCE(v_settings.senior_discount_type, 'percentage') = 'percentage' THEN
      v_senior_disc := ROUND(v_water_charge * (v_settings.senior_discount_value / 100.0), 2);
    ELSE
      v_senior_disc := LEAST(v_water_charge, v_settings.senior_discount_value);
    END IF;
  END IF;

  -- Never double-apply discounts
  IF v_senior_disc = 0 AND COALESCE(v_settings.early_payment_discount_value, 0) > 0 THEN
    IF CURRENT_DATE <= (v_due_date - COALESCE(v_settings.early_payment_days_before_due, 0)) THEN
      IF COALESCE(v_settings.early_payment_discount_type, 'percentage') = 'percentage' THEN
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
