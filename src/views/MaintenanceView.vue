<script setup lang="ts">
import { Wrench, LogOut } from 'lucide-vue-next'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { useSettingsStore } from '@/stores/settings'

const router = useRouter()
const auth = useAuthStore()
const settings = useSettingsStore()

async function handleSignOut() {
  await auth.signOut()
  router.push('/login')
}
</script>

<template>
  <div class="flex min-h-screen items-center justify-center bg-slate-100 p-4">
    <div class="w-full max-w-lg rounded-2xl bg-white p-8 text-center shadow-lg ring-1 ring-slate-200">
      <div class="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-amber-100 text-amber-600">
        <Wrench class="h-7 w-7" />
      </div>
      <h1 class="mt-4 text-2xl font-bold text-slate-900">Scheduled Maintenance</h1>
      <p class="mt-2 text-sm text-slate-600 leading-relaxed">
        {{ settings.maintenanceStatus.maintenance_message }}
      </p>
      <p class="mt-4 text-xs text-slate-400">
        Only authorized system administrators may access AWC Management System during maintenance.
      </p>
      <div class="mt-6 flex justify-center gap-3">
        <button
          type="button"
          class="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          @click="handleSignOut"
        >
          <LogOut class="h-4 w-4" />
          Sign Out
        </button>
      </div>
    </div>
  </div>
</template>
