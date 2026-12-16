<script setup lang="ts">
import { Clipboard, Download, Hand, PenTool, Send, Spline, Trash2 } from 'lucide-vue-next'
import type { InferMode, ToolMode } from '../domain/types'

defineProps<{ tool: ToolMode; inferMode: InferMode; canClear: boolean; canInfer: boolean; canExport: boolean }>()
const emit = defineEmits<{ tool: [tool: ToolMode]; inferMode: [mode: InferMode]; clear: []; infer: []; export: []; copyImage: [] }>()
</script>

<template>
  <div class="toolbar">
    <button type="button" :class="{ active: tool === 'draw' }" @click="emit('tool', 'draw')">
      <Spline :size="16" :stroke-width="1.5" />
      Draw
    </button>
    <button type="button" :class="{ active: tool === 'pen' }" @click="emit('tool', 'pen')">
      <PenTool :size="16" :stroke-width="1.5" />
      Pen
    </button>
    <button type="button" :class="{ active: tool === 'hand' }" @click="emit('tool', 'hand')">
      <Hand :size="16" :stroke-width="1.5" />
      Hand
    </button>
    <span class="divider"></span>
    <select
      class="infer-mode"
      aria-label="Inference mode"
      :value="inferMode"
      @change="emit('inferMode', ($event.target as HTMLSelectElement).value as InferMode)"
    >
      <option value="interactive">Interactive</option>
      <option value="pure">Pure JSON</option>
    </select>
    <button type="button" :disabled="!canInfer" @click="emit('infer')">
      <Send :size="16" :stroke-width="1.5" />
      Infer
    </button>
    <span class="divider"></span>
    <button type="button" :disabled="!canExport" @click="emit('export')">
      <Download :size="16" :stroke-width="1.5" />
      Export
    </button>
    <button type="button" :disabled="!canExport" @click="emit('copyImage')">
      <Clipboard :size="16" :stroke-width="1.5" />
      Copy
    </button>
    <span class="divider"></span>
    <button type="button" :disabled="!canClear" @click="emit('clear')">
      <Trash2 :size="16" :stroke-width="1.5" />
      Clear
    </button>
  </div>
</template>
