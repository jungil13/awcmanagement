-- ============================================================================
-- ABEJO WATER CORP. (AWC) MANAGEMENT SYSTEM
-- 004_seed_data.sql — Default Settings & Development Sample Seed Data
-- ============================================================================

-- 1. Default Company Settings (singleton)
INSERT INTO public.company_settings (
  company_name,
  company_address,
  company_phone,
  company_email,
  payment_instructions,
  accepted_payment_channels,
  billing_reminders,
  maintenance_mode,
  maintenance_message
)
SELECT
  'ABEJO WATER CORP.',
  'GOV. CUENCO AVE., BANILAD (BESIDE WOODRIDGE SCHOOL)',
  'TELE NO. 412-2994',
  'billing@abejowater.com',
  'Please present this Statement of Account when paying over the counter or indicate your Account Number & Invoice Number for online/partner channels.',
  'AWC Banilad Main Office • M. Lhuillier • GCash • Bank Transfer',
  'Please settle your bill on or before the due date to avoid late payment penalties and service interruption.',
  FALSE,
  'AWC Management System is currently undergoing scheduled maintenance. Please check back shortly.'
WHERE NOT EXISTS (SELECT 1 FROM public.company_settings);

-- 2. Default Billing Settings (singleton)
INSERT INTO public.billing_settings (
  vat_rate,
  senior_discount_type,
  senior_discount_value,
  early_payment_discount_type,
  early_payment_discount_value,
  early_payment_days_before_due,
  overdue_penalty_type,
  overdue_penalty_value,
  allow_combined_discounts,
  anomaly_high_multiplier,
  anomaly_min_threshold
)
SELECT
  12.00, 'percentage', 5.00, 'percentage', 0.00, 5, 'percentage', 10.00, FALSE, 2.50, 50.00
WHERE NOT EXISTS (SELECT 1 FROM public.billing_settings);

-- 3. Development Zones
INSERT INTO public.zones (area_name, area_code, rate_per_unit)
VALUES
  ('General Luna', 'GL', 20.00),
  ('Banilad', 'BN', 22.00),
  ('Talamban', 'TB', 21.50),
  ('Mandaue North', 'MN', 23.00)
ON CONFLICT (area_code) DO NOTHING;

-- 4. Sample Billing Periods
INSERT INTO public.billing_periods (label, period_start, period_end, due_date, is_closed)
VALUES
  ('August 2025', '2025-08-01', '2025-08-31', '2025-09-15', TRUE),
  ('September 2025', '2025-09-01', '2025-09-30', '2025-10-15', FALSE),
  ('October 2025', '2025-10-01', '2025-10-31', '2025-11-15', FALSE)
ON CONFLICT (period_start, period_end) DO NOTHING;

-- 5. Sample Development Customers & Meters (idempotent)
DO $$
DECLARE
  v_gl UUID;
  v_bn UUID;
  v_tb UUID;
  v_c1 UUID;
  v_c2 UUID;
  v_c3 UUID;
  v_c4 UUID;
  v_m1 UUID;
  v_m2 UUID;
  v_m3 UUID;
  v_m4 UUID;
  v_aug UUID;
  v_sep UUID;
  v_inv_aug UUID;
  v_inv_sep UUID;
  v_pay_aug UUID;
BEGIN
  SELECT id INTO v_gl FROM public.zones WHERE area_code = 'GL';
  SELECT id INTO v_bn FROM public.zones WHERE area_code = 'BN';
  SELECT id INTO v_tb FROM public.zones WHERE area_code = 'TB';
  SELECT id INTO v_aug FROM public.billing_periods WHERE label = 'August 2025';
  SELECT id INTO v_sep FROM public.billing_periods WHERE label = 'September 2025';

  IF NOT EXISTS (SELECT 1 FROM public.customers WHERE account_number = 'AWC-GL-0001') THEN
    INSERT INTO public.customers (zone_id, account_number, first_name, last_name, middle_name, gender, email, contact_number, address, installation_date, status, is_senior_citizen, notes)
    VALUES (v_gl, 'AWC-GL-0001', 'Juan', 'Dela Cruz', 'Reyes', 'Male', 'juan.delacruz@example.com', '09171234567', '123 Rizal St., General Luna', '2023-03-15', 'active', FALSE, 'Residential connection')
    RETURNING id INTO v_c1;

    INSERT INTO public.meters (customer_id, meter_number, installed_at, is_active, initial_reading)
    VALUES (v_c1, 'MTR-GL-1001', '2023-03-15', TRUE, 0)
    RETURNING id INTO v_m1;

    -- August 2025 verified reading (prev 0 -> curr 11 = 11 m³)
    INSERT INTO public.meter_readings (customer_id, meter_id, billing_period_id, reading_date, previous_reading, current_reading, consumption, status, verified_at)
    VALUES (v_c1, v_m1, v_aug, '2025-08-31', 0, 11, 11, 'verified', NOW());

    -- September 2025 verified reading (prev 11 -> curr 15 = 4 m³)
    INSERT INTO public.meter_readings (customer_id, meter_id, billing_period_id, reading_date, previous_reading, current_reading, consumption, status, verified_at)
    VALUES (v_c1, v_m1, v_sep, '2025-09-11', 11, 15, 4, 'verified', NOW());

    -- Sample August Paid Invoice (₱246.40 = 11 * 20 = 220 + 26.40 VAT)
    INSERT INTO public.invoices (
      invoice_number, customer_id, billing_period_id, zone_id,
      customer_name_snapshot, account_number_snapshot, meter_number_snapshot, address_snapshot,
      zone_name_snapshot, rate_per_unit_snapshot,
      previous_reading, present_reading, consumption,
      water_charge, vat_rate_snapshot, vat_amount, additional_fees_total,
      senior_discount_amount, early_payment_discount_amount, penalty_amount, adjustments_amount,
      total_amount_due, amount_paid, balance_due, status, date_printed, due_date, is_finalized
    ) VALUES (
      'INV-202508-00001', v_c1, v_aug, v_gl,
      'Juan Reyes Dela Cruz', 'AWC-GL-0001', 'MTR-GL-1001', '123 Rizal St., General Luna',
      'General Luna', 20.00,
      0, 11, 11,
      220.00, 12.00, 26.40, 0,
      0, 0, 0, 0,
      246.40, 246.40, 0, 'paid', '2025-08-31', '2025-09-15', TRUE
    ) RETURNING id INTO v_inv_aug;

    INSERT INTO public.payments (customer_id, invoice_id, receipt_number, reference_number, amount_paid, payment_method, date_paid, payment_status, verified_at, remarks)
    VALUES (v_c1, v_inv_aug, 'OR-202508-00001', 'SFCSSAD45645', 246.40, 'M. Lhuillier', '2025-08-31', 'confirmed', NOW(), 'August 2025 settlement')
    RETURNING id INTO v_pay_aug;

    INSERT INTO public.payment_allocations (payment_id, invoice_id, allocated_amount)
    VALUES (v_pay_aug, v_inv_aug, 246.40);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.customers WHERE account_number = 'AWC-BN-0001') THEN
    INSERT INTO public.customers (zone_id, account_number, first_name, last_name, middle_name, gender, email, contact_number, address, installation_date, status, is_senior_citizen, notes)
    VALUES (v_bn, 'AWC-BN-0001', 'Maria', 'Santos', 'Lopez', 'Female', 'maria.santos@example.com', '09189876543', '45 Gov. Cuenco Ave., Banilad', '2022-06-10', 'active', TRUE, 'Senior citizen discount eligible')
    RETURNING id INTO v_c2;

    INSERT INTO public.meters (customer_id, meter_number, installed_at, is_active, initial_reading)
    VALUES (v_c2, 'MTR-BN-2001', '2022-06-10', TRUE, 10)
    RETURNING id INTO v_m2;

    INSERT INTO public.meter_readings (customer_id, meter_id, billing_period_id, reading_date, previous_reading, current_reading, consumption, status, verified_at)
    VALUES (v_c2, v_m2, v_aug, '2025-08-31', 10, 22, 12, 'verified', NOW());

    INSERT INTO public.meter_readings (customer_id, meter_id, billing_period_id, reading_date, previous_reading, current_reading, consumption, status, verified_at)
    VALUES (v_c2, v_m2, v_sep, '2025-09-11', 22, 30, 8, 'verified', NOW());
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.customers WHERE account_number = 'AWC-TB-0001') THEN
    INSERT INTO public.customers (zone_id, account_number, first_name, last_name, middle_name, gender, email, contact_number, address, installation_date, status, is_senior_citizen, notes)
    VALUES (v_tb, 'AWC-TB-0001', 'Carlos', 'Mendoza', 'Tan', 'Male', 'carlos.mendoza@example.com', '09225551234', '88 Talamban Road, Cebu City', '2024-01-20', 'active', FALSE, 'Commercial store')
    RETURNING id INTO v_c3;

    INSERT INTO public.meters (customer_id, meter_number, installed_at, is_active, initial_reading)
    VALUES (v_c3, 'MTR-TB-3001', '2024-01-20', TRUE, 0)
    RETURNING id INTO v_m3;

    INSERT INTO public.meter_readings (customer_id, meter_id, billing_period_id, reading_date, previous_reading, current_reading, consumption, status, verified_at)
    VALUES (v_c3, v_m3, v_aug, '2025-08-31', 0, 25, 25, 'verified', NOW());

    -- Flagged September anomaly example
    INSERT INTO public.meter_readings (customer_id, meter_id, billing_period_id, reading_date, previous_reading, current_reading, consumption, is_flagged, flag_reason, status)
    VALUES (v_c3, v_m3, v_sep, '2025-09-11', 25, 110, 85, TRUE, 'Unusual consumption spike (85.00 m³ vs avg 25.00 m³).', 'flagged');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.customers WHERE account_number = 'AWC-GL-0002') THEN
    INSERT INTO public.customers (zone_id, account_number, first_name, last_name, middle_name, gender, email, contact_number, address, installation_date, status, is_senior_citizen, notes)
    VALUES (v_gl, 'AWC-GL-0002', 'Elena', 'Villanueva', 'Cruz', 'Female', 'elena.v@example.com', '09154443322', '56 Mabini St., General Luna', '2023-11-05', 'inactive', FALSE, 'Temporarily disconnected')
    RETURNING id INTO v_c4;

    INSERT INTO public.meters (customer_id, meter_number, installed_at, is_active, initial_reading)
    VALUES (v_c4, 'MTR-GL-1002', '2023-11-05', TRUE, 0)
    RETURNING id INTO v_m4;
  END IF;
END $$;
