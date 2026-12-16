<script setup lang="ts">
import { Hand, Send, Spline, Trash2 } from 'lucide-vue-next'

defineProps<{ tool: 'draw' | 'hand'; canClear: boolean; canInfer: boolean }>()
const emit = defineEmits<{ tool: [tool: 'draw' | 'hand']; clear: []; infer: [] }>()
</script>

<template>
  <div class="toolbar">
    <button type="button" :class="{ active: tool === 'draw' }" @click="emit('tool', 'draw')">
      <Spline :size="16" :stroke-width="1.5" />
      Draw
    </button>
    <button type="button" :class="{ active: tool === 'hand' }" @click="emit('tool', 'hand')">
      <Hand :size="16" :stroke-width="1.5" />
      Hand
    </button>
    <button type="button" :disabled="!canInfer" @click="emit('infer')">
      <Send :size="16" :stroke-width="1.5" />
      Infer
    </button>
    <span class="divider"></span>
    <button type="button" :disabled="!canClear" @click="emit('clear')">
      <Trash2 :size="16" :stroke-width="1.5" />
      Clear
    </button>
  </div>
</template>
