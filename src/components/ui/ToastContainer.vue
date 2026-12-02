<script setup lang="ts">
import { CheckCircle2, AlertCircle, AlertTriangle, Info, X } from 'lucide-vue-next'
import { useToastStore } from '@/stores/toast'

const toast = useToastStore()
</script>

<template>
  <Teleport to="body">
    <div class="pointer-events-none fixed right-4 top-4 z-[60] flex w-full max-w-sm flex-col gap-2.5">
      <div
        v-for="item in toast.items"
        :key="item.id"
        class="pointer-events-auto flex items-start gap-3 rounded-xl bg-white p-4 shadow-lg ring-1 ring-slate-200 transition-all"
      >
        <CheckCircle2 v-if="item.type === 'success'" class="h-5 w-5 shrink-0 text-emerald-600" />
        <AlertCircle v-else-if="item.type === 'error'" class="h-5 w-5 shrink-0 text-red-600" />
        <AlertTriangle v-else-if="item.type === 'warning'" class="h-5 w-5 shrink-0 text-amber-600" />
        <Info v-else class="h-5 w-5 shrink-0 text-blue-600" />

        <div class="min-w-0 flex-1">
          <p class="text-sm font-semibold text-slate-900">{{ item.title }}</p>
          <p v-if="item.message" class="mt-0.5 text-xs text-slate-600 whitespace-pre-line">
            {{ item.message }}
          </p>
        </div>

        <button
          type="button"
          class="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          @click="toast.remove(item.id)"
        >
          <X class="h-4 w-4" />
        </button>
      </div>
    </div>
  </Teleport>
</template>
