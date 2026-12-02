import { supabase } from '@/lib/supabase'
import type { Zone } from '@/types/database'

export async function listZonesWithCustomerCount(): Promise<Zone[]> {
  const [zonesRes, custRes] = await Promise.all([
    supabase.from('zones').select('*').eq('is_archived', false).order('area_name'),
    supabase.from('customers').select('id, zone_id').neq('status', 'archived'),
  ])
  if (zonesRes.error) throw zonesRes.error
  if (custRes.error) throw custRes.error

  const counts = new Map<string, number>()
  for (const c of custRes.data ?? []) {
    counts.set(c.zone_id, (counts.get(c.zone_id) ?? 0) + 1)
  }

  return ((zonesRes.data ?? []) as Zone[]).map((z) => ({
    ...z,
    customer_count: counts.get(z.id) ?? 0,
  }))
}

export async function createZone(payload: {
  area_name: string
  area_code: string
  rate_per_unit: number
}): Promise<Zone> {
  const { data, error } = await supabase
    .from('zones')
    .insert({
      area_name: payload.area_name.trim(),
      area_code: payload.area_code.trim().toUpperCase(),
      rate_per_unit: payload.rate_per_unit,
    })
    .select()
    .single()
  if (error) throw error
  return data as Zone
}

export async function updateZone(
  id: string,
  payload: { area_name: string; area_code: string; rate_per_unit: number },
): Promise<Zone> {
  const { data, error } = await supabase
    .from('zones')
    .update({
      area_name: payload.area_name.trim(),
      area_code: payload.area_code.trim().toUpperCase(),
      rate_per_unit: payload.rate_per_unit,
    })
    .eq('id', id)
    .select()
    .single()
  if (error) throw error
  return data as Zone
}

export async function deleteZone(id: string): Promise<void> {
  const { count, error: countErr } = await supabase
    .from('customers')
    .select('id', { count: 'exact', head: true })
    .eq('zone_id', id)
    .neq('status', 'archived')

  if (countErr) throw countErr
  if ((count ?? 0) > 0) {
    throw new Error(
      `Cannot delete this zone because ${count} customer account(s) are assigned to it. Reassign or archive them first.`,
    )
  }

  const { error } = await supabase.from('zones').delete().eq('id', id)
  if (error) throw error
}
