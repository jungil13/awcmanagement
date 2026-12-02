import { createRouter, createWebHistory } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { useSettingsStore } from '@/stores/settings'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/login',
      name: 'login',
      component: () => import('@/views/LoginView.vue'),
      meta: { public: true, title: 'Sign In' },
    },
    {
      path: '/maintenance',
      name: 'maintenance',
      component: () => import('@/views/MaintenanceView.vue'),
      meta: { public: true, title: 'Maintenance Mode' },
    },
    {
      path: '/',
      name: 'dashboard',
      component: () => import('@/views/DashboardView.vue'),
      meta: { requiresAuth: true, title: 'Dashboard' },
    },
    {
      path: '/zones',
      name: 'zones',
      component: () => import('@/views/ZonesView.vue'),
      meta: { requiresAuth: true, title: 'Zones Management' },
    },
    {
      path: '/customers',
      name: 'customers',
      component: () => import('@/views/CustomersView.vue'),
      meta: { requiresAuth: true, title: 'Customers' },
    },
    {
      path: '/customers/:id',
      name: 'customer-detail',
      component: () => import('@/views/CustomerDetailView.vue'),
      meta: { requiresAuth: true, title: 'Customer Profile' },
    },
    {
      path: '/invoices/:id/soa',
      name: 'statement-of-account',
      component: () => import('@/views/StatementOfAccountView.vue'),
      meta: { requiresAuth: true, blankLayout: true, title: 'Statement of Account' },
    },
    {
      path: '/bulk-operations',
      name: 'bulk-operations',
      component: () => import('@/views/BulkOperationsView.vue'),
      meta: { requiresAuth: true, title: 'Bulk Operations' },
    },
    {
      path: '/reports',
      name: 'reports',
      component: () => import('@/views/ReportsView.vue'),
      meta: { requiresAuth: true, title: 'Collection Reports' },
    },
    {
      path: '/settings',
      name: 'settings',
      component: () => import('@/views/SettingsView.vue'),
      meta: { requiresAuth: true, title: 'Settings' },
    },
    {
      path: '/:pathMatch(.*)*',
      redirect: '/',
    },
  ],
})

router.beforeEach(async (to) => {
  const auth = useAuthStore()
  const settings = useSettingsStore()

  if (!auth.initialized) {
    await auth.init()
  }

  if (to.meta.requiresAuth && !auth.isAuthenticated) {
    return { name: 'login' }
  }

  if (to.name === 'login' && auth.isAuthenticated) {
    return { name: 'dashboard' }
  }

  if (auth.isAuthenticated) {
    if (!settings.loaded) {
      await settings.fetchMaintenanceStatus()
    }
    if (
      settings.maintenanceStatus.maintenance_mode &&
      !auth.isAdmin &&
      to.name !== 'maintenance'
    ) {
      return { name: 'maintenance' }
    }
    if (!settings.maintenanceStatus.maintenance_mode && to.name === 'maintenance') {
      return { name: 'dashboard' }
    }
  }

  return true
})

export default router
