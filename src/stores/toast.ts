import { defineStore } from 'pinia'
import { ref } from 'vue'

export interface ToastMessage {
  id: number
  title: string
  message?: string
  type: 'success' | 'error' | 'warning' | 'info'
}

export const useToastStore = defineStore('toast', () => {
  const items = ref<ToastMessage[]>([])
  let nextId = 1

  function push(toast: Omit<ToastMessage, 'id'>, durationMs = 4500) {
    const id = nextId++
    items.value.push({ id, ...toast })
    if (durationMs > 0) {
      setTimeout(() => remove(id), durationMs)
    }
  }

  function remove(id: number) {
    items.value = items.value.filter((t) => t.id !== id)
  }

  function success(title: string, message?: string) {
    push({ title, message, type: 'success' })
  }

  function error(title: string, message?: string) {
    push({ title, message, type: 'error' }, 6500)
  }

  function warning(title: string, message?: string) {
    push({ title, message, type: 'warning' }, 5500)
  }

  function info(title: string, message?: string) {
    push({ title, message, type: 'info' })
  }

  return { items, push, remove, success, error, warning, info }
})
