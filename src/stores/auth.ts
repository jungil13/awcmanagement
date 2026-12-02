import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { Session, User } from '@supabase/supabase-js'
import { supabase, isSupabaseConfigured } from '@/lib/supabase'
import type { Profile } from '@/types/database'

export const useAuthStore = defineStore('auth', () => {
  const session = ref<Session | null>(null)
  const user = ref<User | null>(null)
  const profile = ref<Profile | null>(null)
  const initialized = ref(false)
  const loading = ref(false)

  const isAuthenticated = computed(() => Boolean(session.value && user.value))
  const isAdmin = computed(() => profile.value?.role === 'admin' && profile.value?.is_active)
  const isStaff = computed(
    () =>
      Boolean(profile.value?.is_active) &&
      (profile.value?.role === 'admin' || profile.value?.role === 'staff'),
  )

  async function fetchProfile(userId: string) {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle()

    if (error) {
      console.error('Failed to load user profile:', error.message)
      profile.value = null
      return null
    }
    if (!data) {
      const { data: ensured, error: ensureErr } = await supabase.rpc('ensure_my_profile')
      if (!ensureErr && ensured) {
        profile.value = ensured as Profile
        return profile.value
      }
    }
    profile.value = data as Profile | null
    return profile.value
  }

  async function init() {
    if (initialized.value) return
    loading.value = true
    try {
      if (!isSupabaseConfigured) {
        initialized.value = true
        return
      }
      const { data } = await supabase.auth.getSession()
      session.value = data.session
      user.value = data.session?.user ?? null
      if (user.value) {
        await fetchProfile(user.value.id)
      }

      supabase.auth.onAuthStateChange(async (_event, newSession) => {
        session.value = newSession
        user.value = newSession?.user ?? null
        if (user.value) {
          await fetchProfile(user.value.id)
        } else {
          profile.value = null
        }
      })
    } finally {
      loading.value = false
      initialized.value = true
    }
  }

  async function signIn(email: string, password: string) {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) throw error
    session.value = data.session
    user.value = data.user
    if (data.user) {
      await fetchProfile(data.user.id)
    }
    if (profile.value && !profile.value.is_active) {
      await signOut()
      throw new Error('Your staff account is deactivated. Please contact an AWC administrator.')
    }
    return data
  }

  async function signUp(email: string, password: string, fullName: string) {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName } },
    })
    if (error) throw error
    return data
  }

  async function signOut() {
    await supabase.auth.signOut()
    session.value = null
    user.value = null
    profile.value = null
  }

  return {
    session,
    user,
    profile,
    initialized,
    loading,
    isAuthenticated,
    isAdmin,
    isStaff,
    init,
    fetchProfile,
    signIn,
    signUp,
    signOut,
  }
})
