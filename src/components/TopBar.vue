<script setup lang="ts">
import { ImagePlus } from 'lucide-vue-next'

defineProps<{ zoom: number }>()
const emit = defineEmits<{ import: [] }>()
</script>

<template>
  <header class="topbar">
    <div class="topbar-side">
      <span class="project-name">Content-Aware Sketch</span>
      <button type="button" @click="emit('import')">
        <ImagePlus :size="16" :stroke-width="1.5" />
        Import
      </button>
    </div>
    <span class="zoom">{{ Math.round(zoom * 100) }}%</span>
  </header>
</template>
