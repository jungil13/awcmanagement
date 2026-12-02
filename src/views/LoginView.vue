<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { Lock, Mail, UserPlus, AlertCircle } from 'lucide-vue-next'
import { useAuthStore } from '@/stores/auth'
import { useSettingsStore } from '@/stores/settings'
import { useToastStore } from '@/stores/toast'
import { isSupabaseConfigured } from '@/lib/supabase'

const router = useRouter()
const auth = useAuthStore()
const settings = useSettingsStore()
const toast = useToastStore()

const isRegisterMode = ref(false)
const email = ref('')
const password = ref('')
const fullName = ref('')
const loading = ref(false)
const errorMessage = ref('')

async function handleSubmit() {
  errorMessage.value = ''
  loading.value = true
  try {
    if (isRegisterMode.value) {
      await auth.signUp(email.value.trim(), password.value, fullName.value.trim())
      toast.success(
        'Staff account created',
        'If email confirmation is enabled in Supabase, please check your inbox before signing in.',
      )
      isRegisterMode.value = false
    } else {
      await auth.signIn(email.value.trim(), password.value)
      await settings.fetchMaintenanceStatus()
      if (settings.maintenanceStatus.maintenance_mode && !auth.isAdmin) {
        router.push('/maintenance')
      } else {
        router.push('/')
      }
    }
  } catch (err: unknown) {
    errorMessage.value = err instanceof Error ? err.message : 'Authentication failed.'
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  settings.fetchMaintenanceStatus()
})
</script>

<template>
  <div class="flex min-h-screen items-center justify-center bg-gradient-to-br from-[#0f1f3d] via-[#152c54] to-[#1e3a6d] p-4">
    <div class="w-full max-w-md rounded-2xl bg-white p-8 shadow-2xl">
      <div class="text-center">
        <div class="mx-auto flex h-20 w-60 items-center justify-center overflow-hidden">
          <img
            src="/awclogo.png"
            alt="Abejo Waters Corporation Logo"
            class="h-full w-full scale-[2.2] object-contain"
          />
        </div>
        <h1 class="mt-3 text-xl font-bold text-slate-900">
          {{ settings.maintenanceStatus.company_name || 'ABEJO WATERS CORP.' }}
        </h1>
        <p class="mt-1 text-sm text-slate-500">
          Water Billing & Collection Management System
        </p>
      </div>

      <div
        v-if="!isSupabaseConfigured"
        class="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-800"
      >
        <p class="font-semibold">Supabase Not Configured</p>
        <p class="mt-1">
          Copy <code>.env.example</code> to <code>.env</code> and set
          <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_PUBLISHABLE_KEY</code>.
        </p>
      </div>

      <div
        v-if="settings.maintenanceStatus.maintenance_mode"
        class="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800"
      >
        Maintenance mode is active. Only authorized administrators may sign in to manage the system.
      </div>

      <div
        v-if="errorMessage"
        class="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700"
      >
        <AlertCircle class="h-4 w-4 shrink-0 mt-0.5" />
        <span>{{ errorMessage }}</span>
      </div>

      <form class="mt-6 space-y-4" @submit.prevent="handleSubmit">
        <div v-if="isRegisterMode">
          <label class="block text-xs font-semibold uppercase tracking-wide text-slate-600">
            Full Name
          </label>
          <div class="relative mt-1.5">
            <UserPlus class="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              v-model="fullName"
              type="text"
              required
              placeholder="e.g. Maria Dela Cruz"
              class="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
        </div>

        <div>
          <label class="block text-xs font-semibold uppercase tracking-wide text-slate-600">
            Email Address
          </label>
          <div class="relative mt-1.5">
            <Mail class="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              v-model="email"
              type="email"
              required
              placeholder="staff@abejowater.com"
              class="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
        </div>

        <div>
          <label class="block text-xs font-semibold uppercase tracking-wide text-slate-600">
            Password
          </label>
          <div class="relative mt-1.5">
            <Lock class="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              v-model="password"
              type="password"
              required
              minlength="6"
              placeholder="••••••••"
              class="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
        </div>

        <button
          type="submit"
          :disabled="loading || !isSupabaseConfigured"
          class="w-full rounded-lg bg-blue-600 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50"
        >
          {{ loading ? 'Please wait...' : isRegisterMode ? 'Create Staff Account' : 'Sign In' }}
        </button>
      </form>

      <div class="mt-5 text-center text-xs text-slate-500">
        <button
          type="button"
          class="font-medium text-blue-600 hover:underline"
          @click="isRegisterMode = !isRegisterMode; errorMessage = ''"
        >
          {{ isRegisterMode ? 'Already have an account? Sign In' : 'Register authorized staff account' }}
        </button>
      </div>
    </div>
  </div>
</template>
