import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { supabase, isSupabaseConfigured } from '@/lib/supabase'
import type { NotificationItem } from '@/types/database'

export const useNotificationsStore = defineStore('notifications', () => {
  const items = ref<NotificationItem[]>([])
  const loading = ref(false)

  const unreadCount = computed(() => items.value.filter((n) => !n.is_read).length)

  async function fetchNotifications() {
    if (!isSupabaseConfigured) return
    loading.value = true
    try {
      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(20)
      if (!error && data) {
        items.value = data as NotificationItem[]
      }
    } finally {
      loading.value = false
    }
  }

  async function markAsRead(id: string) {
    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('id', id)
    if (!error) {
      const target = items.value.find((n) => n.id === id)
      if (target) target.is_read = true
    }
  }

  async function markAllAsRead() {
    const unreadIds = items.value.filter((n) => !n.is_read).map((n) => n.id)
    if (unreadIds.length === 0) return
    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .in('id', unreadIds)
    if (!error) {
      items.value.forEach((n) => {
        n.is_read = true
      })
    }
  }

  return { items, loading, unreadCount, fetchNotifications, markAsRead, markAllAsRead }
})
