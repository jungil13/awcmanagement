<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
  status: string
}>()

const config = computed(() => {
  const s = (props.status || '').toLowerCase()
  if (['active', 'paid', 'verified', 'confirmed', 'applied'].includes(s)) {
    return {
      classes: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
      dot: 'bg-emerald-500',
    }
  }
  if (['pending', 'partially_paid'].includes(s)) {
    return {
      classes: 'bg-amber-50 text-amber-700 ring-amber-600/20',
      dot: 'bg-amber-500',
    }
  }
  if (['overdue', 'flagged', 'inactive', 'rejected', 'void', 'archived', 'waived'].includes(s)) {
    return {
      classes: 'bg-red-50 text-red-700 ring-red-600/20',
      dot: 'bg-red-500',
    }
  }
  return {
    classes: 'bg-slate-100 text-slate-700 ring-slate-500/20',
    dot: 'bg-slate-400',
  }
})

const label = computed(() =>
  (props.status || '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase()),
)
</script>

<template>
  <span
    class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset"
    :class="config.classes"
  >
    <span class="h-1.5 w-1.5 rounded-full" :class="config.dot" />
    {{ label }}
  </span>
</template>
