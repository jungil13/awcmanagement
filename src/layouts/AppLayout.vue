<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import {
  LayoutDashboard,
  MapPin,
  Users,
  Layers,
  BarChart3,
  Settings,
  Bell,
  LogOut,
  Menu,
  X,
  ChevronRight,
  PanelLeftClose,
  PanelLeftOpen,
  AlertTriangle,
} from 'lucide-vue-next'
import { useAuthStore } from '@/stores/auth'
import { useNotificationsStore } from '@/stores/notifications'
import { useSettingsStore } from '@/stores/settings'
import { formatDate } from '@/utils/billing'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const notifications = useNotificationsStore()
const settings = useSettingsStore()

const mobileOpen = ref(false)
const collapsed = ref(false)
const notifOpen = ref(false)

const navItems = [
  { name: 'Dashboard', to: '/', icon: LayoutDashboard },
  { name: 'Zones', to: '/zones', icon: MapPin },
  { name: 'Customers', to: '/customers', icon: Users },
  { name: 'Bulk Operations', to: '/bulk-operations', icon: Layers },
  { name: 'Collection Reports', to: '/reports', icon: BarChart3 },
  { name: 'Settings', to: '/settings', icon: Settings },
]

const pageTitle = computed(() => (route.meta.title as string) || 'Dashboard')
const breadcrumbs = computed(() => {
  const crumbs = [{ label: 'AWC', to: '/' }]
  if (route.path.startsWith('/customers/') && route.params.id) {
    crumbs.push({ label: 'Customers', to: '/customers' })
    crumbs.push({ label: 'Customer Profile', to: route.fullPath })
  } else if (route.path !== '/') {
    crumbs.push({ label: pageTitle.value, to: route.fullPath })
  } else {
    crumbs.push({ label: 'Dashboard', to: '/' })
  }
  return crumbs
})

function isActive(path: string): boolean {
  if (path === '/') return route.path === '/'
  return route.path === path || route.path.startsWith(`${path}/`)
}

async function handleLogout() {
  await auth.signOut()
  router.push('/login')
}

onMounted(() => {
  notifications.fetchNotifications()
  settings.fetchAll()
})
</script>

<template>
  <div class="flex min-h-screen bg-slate-50">
    <!-- Mobile backdrop -->
    <div
      v-if="mobileOpen"
      class="fixed inset-0 z-30 bg-slate-900/50 lg:hidden"
      @click="mobileOpen = false"
    />

    <!-- White Fixed Sidebar -->
    <aside
      class="no-print fixed inset-y-0 left-0 z-40 flex flex-col border-r border-slate-200 bg-white text-slate-700 transition-all duration-200"
      :class="[
        collapsed ? 'w-20' : 'w-64',
        mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0',
      ]"
    >
      <div class="flex h-20 items-center justify-between border-b border-slate-200 px-3">
        <RouterLink to="/" class="flex min-w-0 flex-1 items-center gap-2.5 overflow-hidden">
          <div
            class="flex shrink-0 items-center justify-center overflow-hidden"
            :class="collapsed ? 'mx-auto h-10 w-10' : 'h-12 w-[126px]'"
          >
            <img
              src="/awclogo.png"
              alt="Abejo Waters Corporation Logo"
              class="h-full w-full object-contain transition-transform duration-200"
              :class="collapsed ? 'scale-[2.2]' : 'scale-[2.1]'"
            />
          </div>
          <template v-if="!collapsed">
            <div class="h-8 w-px shrink-0 bg-slate-200" />
            <div class="min-w-0 leading-tight">
              <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Management
              </p>
              <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                System
              </p>
            </div>
          </template>
        </RouterLink>
        <button
          type="button"
          class="hidden shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 lg:inline-flex"
          @click="collapsed = !collapsed"
        >
          <PanelLeftClose v-if="!collapsed" class="h-4 w-4" />
          <PanelLeftOpen v-else class="h-4 w-4" />
        </button>
        <button
          type="button"
          class="shrink-0 rounded-lg p-1 text-slate-400 hover:text-slate-700 lg:hidden"
          @click="mobileOpen = false"
        >
          <X class="h-5 w-5" />
        </button>
      </div>

      <nav class="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        <RouterLink
          v-for="item in navItems"
          :key="item.to"
          :to="item.to"
          class="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors"
          :class="
            isActive(item.to)
              ? 'bg-slate-100 font-semibold text-slate-900'
              : 'font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          "
          @click="mobileOpen = false"
        >
          <component
            :is="item.icon"
            class="h-5 w-5 shrink-0"
            :class="isActive(item.to) ? 'text-blue-700' : 'text-slate-500'"
          />
          <span v-if="!collapsed" class="truncate">{{ item.name }}</span>
        </RouterLink>
      </nav>

      <div class="border-t border-slate-200 p-3">
        <div
          v-if="!collapsed"
          class="mb-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600"
        >
          <p class="truncate font-semibold text-slate-900">
            {{ auth.profile?.full_name || auth.user?.email || 'Staff User' }}
          </p>
          <p class="mt-0.5 capitalize text-blue-700">Role: {{ auth.profile?.role || 'staff' }}</p>
        </div>
        <button
          type="button"
          class="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-red-50 hover:text-red-600"
          @click="handleLogout"
        >
          <LogOut class="h-5 w-5 shrink-0" />
          <span v-if="!collapsed">Logout</span>
        </button>
      </div>
    </aside>

    <!-- Main Content Area -->
    <div
      class="flex min-w-0 flex-1 flex-col transition-all duration-200"
      :class="collapsed ? 'lg:pl-20' : 'lg:pl-64'"
    >
      <!-- Top Navigation Bar -->
      <header class="no-print sticky top-0 z-20 flex h-16 items-center justify-between border-b border-slate-200 bg-white px-4 lg:px-8">
        <div class="flex items-center gap-3">
          <button
            type="button"
            class="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
            @click="mobileOpen = true"
          >
            <Menu class="h-5 w-5" />
          </button>
          <div>
            <h1 class="text-lg font-bold text-slate-900">{{ pageTitle }}</h1>
            <nav class="hidden items-center gap-1 text-xs text-slate-500 sm:flex">
              <template v-for="(crumb, idx) in breadcrumbs" :key="crumb.to">
                <ChevronRight v-if="idx > 0" class="h-3.5 w-3.5 text-slate-400" />
                <RouterLink
                  :to="crumb.to"
                  class="hover:text-blue-600"
                  :class="idx === breadcrumbs.length - 1 ? 'font-medium text-slate-700' : ''"
                >
                  {{ crumb.label }}
                </RouterLink>
              </template>
            </nav>
          </div>
        </div>

        <div class="flex items-center gap-3">
          <div
            v-if="settings.company.maintenance_mode"
            class="hidden items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800 md:flex"
          >
            <AlertTriangle class="h-3.5 w-3.5" />
            Maintenance Mode Active
          </div>

          <!-- Notifications Dropdown -->
          <div class="relative">
            <button
              type="button"
              class="relative rounded-lg p-2 text-slate-600 hover:bg-slate-100"
              @click="notifOpen = !notifOpen"
            >
              <Bell class="h-5 w-5" />
              <span
                v-if="notifications.unreadCount > 0"
                class="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white"
              >
                {{ notifications.unreadCount }}
              </span>
            </button>

            <div
              v-if="notifOpen"
              class="absolute right-0 mt-2 w-80 rounded-xl bg-white p-3 shadow-xl ring-1 ring-slate-200"
            >
              <div class="flex items-center justify-between border-b border-slate-100 pb-2">
                <span class="text-sm font-semibold text-slate-900">Notifications</span>
                <button
                  v-if="notifications.unreadCount > 0"
                  type="button"
                  class="text-xs font-medium text-blue-600 hover:underline"
                  @click="notifications.markAllAsRead"
                >
                  Mark all read
                </button>
              </div>
              <div class="mt-2 max-h-72 space-y-2 overflow-y-auto">
                <p v-if="notifications.items.length === 0" class="py-6 text-center text-xs text-slate-500">
                  No notifications yet.
                </p>
                <div
                  v-for="n in notifications.items"
                  :key="n.id"
                  class="cursor-pointer rounded-lg p-2.5 text-xs transition-colors"
                  :class="n.is_read ? 'bg-white text-slate-600' : 'bg-blue-50/70 text-slate-800'"
                  @click="notifications.markAsRead(n.id)"
                >
                  <p class="font-semibold">{{ n.title }}</p>
                  <p class="mt-0.5 text-slate-600">{{ n.message }}</p>
                  <p class="mt-1 text-[10px] text-slate-400">{{ formatDate(n.created_at, 'MMM D, h:mm A') }}</p>
                </div>
              </div>
            </div>
          </div>

          <div class="hidden h-8 w-px bg-slate-200 sm:block" />

          <div class="hidden items-center gap-2.5 sm:flex">
            <div class="flex h-8 w-8 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white">
              {{ (auth.profile?.full_name || auth.user?.email || 'A').charAt(0).toUpperCase() }}
            </div>
            <div class="text-left">
              <p class="text-xs font-semibold text-slate-800">
                {{ auth.profile?.full_name || 'Staff Member' }}
              </p>
              <p class="text-[11px] capitalize text-slate-500">
                {{ auth.profile?.role || 'staff' }}
              </p>
            </div>
          </div>
        </div>
      </header>

      <main class="flex-1 p-4 lg:p-8">
        <slot />
      </main>
    </div>
  </div>
</template>
