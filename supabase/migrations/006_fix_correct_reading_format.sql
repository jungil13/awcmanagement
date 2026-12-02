-- Fix PostgreSQL format() specifier in correct_meter_reading (%.2f -> %s with ROUND)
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

  UPDATE public.meter_readings SET is_current = FALSE WHERE id = p_reading_id;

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
