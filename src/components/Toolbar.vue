<script setup lang="ts">
import { Spline, Trash2 } from 'lucide-vue-next'

defineProps<{ canClear: boolean }>()
const emit = defineEmits<{ clear: [] }>()
</script>

<template>
  <div class="toolbar">
    <button type="button" class="active">
      <Spline :size="16" :stroke-width="1.5" />
      Draw
    </button>
    <span class="divider"></span>
    <button type="button" :disabled="!canClear" @click="emit('clear')">
      <Trash2 :size="16" :stroke-width="1.5" />
      Clear
    </button>
  </div>
</template>
