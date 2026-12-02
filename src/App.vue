<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, RouterView } from 'vue-router'
import AppLayout from '@/layouts/AppLayout.vue'
import ToastContainer from '@/components/ui/ToastContainer.vue'

const route = useRoute()
const useShell = computed(() => !route.meta.public && !route.meta.blankLayout)
</script>

<template>
  <ToastContainer />
  <AppLayout v-if="useShell">
    <RouterView />
  </AppLayout>
  <RouterView v-else />
</template>
