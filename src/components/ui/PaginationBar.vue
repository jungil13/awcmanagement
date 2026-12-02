<script setup lang="ts">
import { computed } from 'vue'
import { ChevronLeft, ChevronRight } from 'lucide-vue-next'

const props = defineProps<{
  page: number
  pageSize: number
  total: number
  pageSizes?: number[]
}>()

const emit = defineEmits<{
  'update:page': [value: number]
  'update:pageSize': [value: number]
}>()

const totalPages = computed(() => Math.max(1, Math.ceil(props.total / props.pageSize)))
const startIdx = computed(() => (props.total === 0 ? 0 : (props.page - 1) * props.pageSize + 1))
const endIdx = computed(() => Math.min(props.total, props.page * props.pageSize))
</script>

<template>
  <div class="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
    <div class="flex items-center gap-2">
      <span>Rows per page:</span>
      <select
        :value="pageSize"
        class="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-sm text-slate-700 focus:border-blue-500 focus:outline-none"
        @change="emit('update:pageSize', Number(($event.target as HTMLSelectElement).value))"
      >
        <option v-for="size in pageSizes || [10, 25, 50, 100]" :key="size" :value="size">
          {{ size }}
        </option>
      </select>
      <span class="ml-2 text-slate-500">
        Showing {{ startIdx }}–{{ endIdx }} of {{ total }}
      </span>
    </div>

    <div class="flex items-center gap-2">
      <button
        type="button"
        class="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
        :disabled="page <= 1"
        @click="emit('update:page', page - 1)"
      >
        <ChevronLeft class="h-4 w-4" /> Prev
      </button>
      <span class="px-2 text-xs font-medium text-slate-700">
        Page {{ page }} of {{ totalPages }}
      </span>
      <button
        type="button"
        class="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
        :disabled="page >= totalPages"
        @click="emit('update:page', page + 1)"
      >
        Next <ChevronRight class="h-4 w-4" />
      </button>
    </div>
  </div>
</template>
