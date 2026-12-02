import { supabase } from '@/lib/supabase'
import type { Customer, CustomerStatus, GenderType, Meter } from '@/types/database'

export interface CustomerFilters {
  accountNumber: string
  customerName: string
  zoneId: string
  status: string
  page: number
  pageSize: number
}

export interface CustomerFormPayload {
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
  meter_number: string
}

export async function listCustomers(
  filters: CustomerFilters,
): Promise<{ rows: Customer[]; total: number }> {
  let query = supabase
    .from('customers')
    .select('*, zone:zones(*), meters(*)', { count: 'exact' })
    .neq('status', 'archived')

  if (filters.accountNumber.trim()) {
    query = query.ilike('account_number', `%${filters.accountNumber.trim()}%`)
  }
  if (filters.zoneId) {
    query = query.eq('zone_id', filters.zoneId)
  }
  if (filters.status) {
    query = query.eq('status', filters.status)
  }
  if (filters.customerName.trim()) {
    const q = filters.customerName.trim()
    query = query.or(`first_name.ilike.%${q}%,last_name.ilike.%${q}%,middle_name.ilike.%${q}%`)
  }

  const from = (filters.page - 1) * filters.pageSize
  const to = from + filters.pageSize - 1

  const { data, count, error } = await query
    .order('created_at', { ascending: false })
    .range(from, to)

  if (error) throw error

  const rows = ((data ?? []) as Array<Customer & { meters?: Meter[] }>).map((c) => ({
    ...c,
    active_meter: c.meters?.find((m) => m.is_active) ?? null,
  }))

  return { rows, total: count ?? 0 }
}

export async function getCustomerById(id: string): Promise<Customer> {
  const { data, error } = await supabase
    .from('customers')
    .select('*, zone:zones(*), meters(*)')
    .eq('id', id)
    .single()

  if (error) throw error
  const raw = data as Customer & { meters?: Meter[] }
  return {
    ...raw,
    active_meter: raw.meters?.find((m) => m.is_active) ?? null,
  }
}

export async function generateNextAccountNumber(zoneId: string): Promise<string> {
  const { data, error } = await supabase.rpc('generate_account_number', { p_zone_id: zoneId })
  if (error) throw error
  return String(data)
}

export async function createCustomer(payload: CustomerFormPayload): Promise<Customer> {
  const accNum = payload.account_number.trim()
  const meterNum = payload.meter_number.trim()

  // Check duplicate account number
  const { data: existingAcc } = await supabase
    .from('customers')
    .select('id')
    .eq('account_number', accNum)
    .maybeSingle()
  if (existingAcc) {
    throw new Error(`Account number "${accNum}" is already assigned to another customer.`)
  }

  // Check duplicate active meter number
  if (meterNum) {
    const { data: existingMeter } = await supabase
      .from('meters')
      .select('id')
      .eq('meter_number', meterNum)
      .eq('is_active', true)
      .maybeSingle()
    if (existingMeter) {
      throw new Error(`Meter number "${meterNum}" is already active on another account.`)
    }
  }

  const { data: cust, error } = await supabase
    .from('customers')
    .insert({
      zone_id: payload.zone_id,
      account_number: accNum,
      first_name: payload.first_name.trim(),
      last_name: payload.last_name.trim(),
      middle_name: payload.middle_name.trim(),
      gender: payload.gender,
      email: payload.email.trim(),
      contact_number: payload.contact_number.trim(),
      address: payload.address.trim(),
      installation_date: payload.installation_date,
      status: payload.status,
      is_senior_citizen: payload.is_senior_citizen,
      notes: payload.notes.trim(),
    })
    .select()
    .single()

  if (error) throw error

  if (meterNum) {
    const { error: meterErr } = await supabase.from('meters').insert({
      customer_id: cust.id,
      meter_number: meterNum,
      installed_at: payload.installation_date,
      is_active: true,
      initial_reading: 0,
    })
    if (meterErr) throw meterErr
  }

  return cust as Customer
}

export async function updateCustomer(
  id: string,
  payload: CustomerFormPayload,
): Promise<Customer> {
  const accNum = payload.account_number.trim()
  const meterNum = payload.meter_number.trim()

  const { data: existingAcc } = await supabase
    .from('customers')
    .select('id')
    .eq('account_number', accNum)
    .neq('id', id)
    .maybeSingle()
  if (existingAcc) {
    throw new Error(`Account number "${accNum}" is already used by another customer.`)
  }

  if (meterNum) {
    const { data: existingMeter } = await supabase
      .from('meters')
      .select('id, customer_id')
      .eq('meter_number', meterNum)
      .eq('is_active', true)
      .neq('customer_id', id)
      .maybeSingle()
    if (existingMeter) {
      throw new Error(`Meter number "${meterNum}" is already active on another customer.`)
    }
  }

  const { data: cust, error } = await supabase
    .from('customers')
    .update({
      zone_id: payload.zone_id,
      account_number: accNum,
      first_name: payload.first_name.trim(),
      last_name: payload.last_name.trim(),
      middle_name: payload.middle_name.trim(),
      gender: payload.gender,
      email: payload.email.trim(),
      contact_number: payload.contact_number.trim(),
      address: payload.address.trim(),
      installation_date: payload.installation_date,
      status: payload.status,
      is_senior_citizen: payload.is_senior_citizen,
      notes: payload.notes.trim(),
    })
    .eq('id', id)
    .select()
    .single()

  if (error) throw error

  // Sync active meter record if meter number changed
  const { data: currentMeter } = await supabase
    .from('meters')
    .select('*')
    .eq('customer_id', id)
    .eq('is_active', true)
    .maybeSingle()

  if (meterNum) {
    if (!currentMeter) {
      await supabase.from('meters').insert({
        customer_id: id,
        meter_number: meterNum,
        installed_at: payload.installation_date,
        is_active: true,
        initial_reading: 0,
      })
    } else if (currentMeter.meter_number !== meterNum) {
      await supabase
        .from('meters')
        .update({ meter_number: meterNum })
        .eq('id', currentMeter.id)
    }
  }

  return cust as Customer
}

export async function archiveCustomer(id: string): Promise<void> {
  const { error } = await supabase
    .from('customers')
    .update({ status: 'archived' })
    .eq('id', id)
  if (error) throw error
}
