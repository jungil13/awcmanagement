<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useForm } from 'vee-validate'
import { toTypedSchema } from '@vee-validate/zod'
import { z } from 'zod'
import { Plus, Search, Pencil, Trash2, X, MapPin } from 'lucide-vue-next'
import {
  listZonesWithCustomerCount,
  createZone,
  updateZone,
  deleteZone,
} from '@/services/zonesService'
import type { Zone } from '@/types/database'
import { formatPeso } from '@/utils/billing'
import { useToastStore } from '@/stores/toast'
import { useAuthStore } from '@/stores/auth'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'

const toast = useToastStore()
const auth = useAuthStore()

const zones = ref<Zone[]>([])
const loading = ref(true)
const search = ref('')
const modalOpen = ref(false)
const editingZone = ref<Zone | null>(null)
const saving = ref(false)

const deleteTarget = ref<Zone | null>(null)
const deleting = ref(false)

const zoneSchema = toTypedSchema(
  z.object({
    area_name: z.string().min(2, 'Area name must be at least 2 characters'),
    area_code: z
      .string()
      .min(2, 'Area code must be 2–10 characters')
      .max(10, 'Area code max 10 characters'),
    rate_per_unit: z.coerce.number().min(0, 'Rate per unit cannot be negative'),
  }),
)

const { handleSubmit, defineField, errors, resetForm, setValues } = useForm({
  validationSchema: zoneSchema,
  initialValues: { area_name: '', area_code: '', rate_per_unit: 20 },
})

const [areaName, areaNameAttrs] = defineField('area_name')
const [areaCode, areaCodeAttrs] = defineField('area_code')
const [ratePerUnit, ratePerUnitAttrs] = defineField('rate_per_unit')

const filteredZones = computed(() => {
  const q = search.value.trim().toLowerCase()
  if (!q) return zones.value
  return zones.value.filter(
    (z) =>
      z.area_name.toLowerCase().includes(q) ||
      z.area_code.toLowerCase().includes(q),
  )
})

async function fetchZones() {
  loading.value = true
  try {
    zones.value = await listZonesWithCustomerCount()
  } catch (err: unknown) {
    toast.error('Failed to load zones', err instanceof Error ? err.message : undefined)
  } finally {
    loading.value = false
  }
}

function openCreate() {
  editingZone.value = null
  resetForm({ values: { area_name: '', area_code: '', rate_per_unit: 20 } })
  modalOpen.value = true
}

function openEdit(zone: Zone) {
  editingZone.value = zone
  setValues({
    area_name: zone.area_name,
    area_code: zone.area_code,
    rate_per_unit: Number(zone.rate_per_unit),
  })
  modalOpen.value = true
}

const onSubmit = handleSubmit(async (values) => {
  saving.value = true
  try {
    if (editingZone.value) {
      await updateZone(editingZone.value.id, values)
      toast.success('Zone updated', `${values.area_name} rate and details saved.`)
    } else {
      await createZone(values)
      toast.success('Zone created', `${values.area_name} added to service areas.`)
    }
    modalOpen.value = false
    await fetchZones()
  } catch (err: unknown) {
    toast.error('Unable to save zone', err instanceof Error ? err.message : undefined)
  } finally {
    saving.value = false
  }
})

async function confirmDelete() {
  if (!deleteTarget.value) return
  deleting.value = true
  try {
    await deleteZone(deleteTarget.value.id)
    toast.success('Zone deleted', `${deleteTarget.value.area_name} was removed.`)
    deleteTarget.value = null
    await fetchZones()
  } catch (err: unknown) {
    toast.error('Cannot delete zone', err instanceof Error ? err.message : undefined)
    deleteTarget.value = null
  } finally {
    deleting.value = false
  }
}

onMounted(fetchZones)
</script>

<template>
  <div class="space-y-5">
    <!-- Header Actions -->
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div class="relative w-full max-w-sm">
        <Search class="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
        <input
          v-model="search"
          type="text"
          placeholder="Search zones by area or code..."
          class="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm focus:border-blue-500 focus:outline-none"
        />
      </div>

      <button
        type="button"
        class="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-blue-700"
        @click="openCreate"
      >
        <Plus class="h-4 w-4" />
        Add Zone
      </button>
    </div>

    <!-- Zones Table -->
    <div class="overflow-hidden rounded-xl bg-white shadow-xs ring-1 ring-slate-200">
      <div class="overflow-x-auto">
        <table class="w-full text-left text-sm">
          <thead class="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
            <tr>
              <th class="px-5 py-3.5">Area</th>
              <th class="px-5 py-3.5">Area Code</th>
              <th class="px-5 py-3.5">Rate per Unit (₱/m³)</th>
              <th class="px-5 py-3.5">Customers</th>
              <th class="px-5 py-3.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-if="loading">
              <td colspan="5" class="px-5 py-10 text-center text-slate-400">Loading zones...</td>
            </tr>
            <tr v-else-if="filteredZones.length === 0">
              <td colspan="5" class="px-5 py-10 text-center text-slate-400">
                No service zones match your search.
              </td>
            </tr>
            <tr v-for="zone in filteredZones" :key="zone.id" class="hover:bg-slate-50/70">
              <td class="px-5 py-3.5 font-semibold text-slate-900">
                <div class="flex items-center gap-2">
                  <MapPin class="h-4 w-4 text-blue-600" />
                  {{ zone.area_name }}
                </div>
              </td>
              <td class="px-5 py-3.5">
                <span class="rounded-md bg-slate-100 px-2.5 py-1 font-mono text-xs font-semibold text-slate-700">
                  {{ zone.area_code }}
                </span>
              </td>
              <td class="px-5 py-3.5 font-semibold text-slate-800">
                {{ formatPeso(zone.rate_per_unit) }}
              </td>
              <td class="px-5 py-3.5 text-slate-600">
                {{ zone.customer_count ?? 0 }} account(s)
              </td>
              <td class="px-5 py-3.5 text-right">
                <div class="inline-flex items-center gap-2">
                  <button
                    type="button"
                    class="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    @click="openEdit(zone)"
                  >
                    <Pencil class="h-3.5 w-3.5" /> Edit
                  </button>
                  <button
                    v-if="auth.isAdmin"
                    type="button"
                    class="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50"
                    @click="deleteTarget = zone"
                  >
                    <Trash2 class="h-3.5 w-3.5" /> Delete
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Add / Edit Zone Modal -->
    <Teleport to="body">
      <div
        v-if="modalOpen"
        class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      >
        <div class="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
          <div class="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 class="text-base font-bold text-slate-900">
              {{ editingZone ? 'Edit Service Zone' : 'Add Service Zone' }}
            </h3>
            <button
              type="button"
              class="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              @click="modalOpen = false"
            >
              <X class="h-4 w-4" />
            </button>
          </div>

          <form class="mt-4 space-y-4" @submit.prevent="onSubmit">
            <div>
              <label class="block text-xs font-semibold text-slate-700">Area Name</label>
              <input
                v-model="areaName"
                v-bind="areaNameAttrs"
                type="text"
                placeholder="e.g. General Luna"
                class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              />
              <p v-if="errors.area_name" class="mt-1 text-xs text-red-600">{{ errors.area_name }}</p>
            </div>

            <div>
              <label class="block text-xs font-semibold text-slate-700">Area Code</label>
              <input
                v-model="areaCode"
                v-bind="areaCodeAttrs"
                type="text"
                placeholder="e.g. GL"
                class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase focus:border-blue-500 focus:outline-none"
              />
              <p v-if="errors.area_code" class="mt-1 text-xs text-red-600">{{ errors.area_code }}</p>
            </div>

            <div>
              <label class="block text-xs font-semibold text-slate-700">Rate per Unit (₱ / m³)</label>
              <input
                v-model="ratePerUnit"
                v-bind="ratePerUnitAttrs"
                type="number"
                step="0.01"
                min="0"
                class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              />
              <p v-if="errors.rate_per_unit" class="mt-1 text-xs text-red-600">
                {{ errors.rate_per_unit }}
              </p>
            </div>

            <div class="flex justify-end gap-3 pt-2">
              <button
                type="button"
                class="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                @click="modalOpen = false"
              >
                Cancel
              </button>
              <button
                type="submit"
                :disabled="saving"
                class="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {{ saving ? 'Saving...' : editingZone ? 'Save Changes' : 'Create Zone' }}
              </button>
            </div>
          </form>
        </div>
      </div>
    </Teleport>

    <ConfirmDialog
      :open="Boolean(deleteTarget)"
      title="Delete Zone"
      :message="`Are you sure you want to delete ${deleteTarget?.area_name} (${deleteTarget?.area_code})? Zones with assigned customers cannot be deleted.`"
      confirm-text="Delete Zone"
      variant="danger"
      :loading="deleting"
      @confirm="confirmDelete"
      @cancel="deleteTarget = null"
    />
  </div>
</template>
