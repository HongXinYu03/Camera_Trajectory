<script setup lang="ts">
import { Clipboard, Download, Eye, EyeOff, Hand, MousePointer2, PenTool, Send, Spline, Trash2 } from 'lucide-vue-next'
import type { ToolMode } from '../domain/types'

defineProps<{
  tool: ToolMode
  showProxies: boolean
  canEdit: boolean
  canClear: boolean
  canInfer: boolean
  canExport: boolean
}>()
const emit = defineEmits<{
  tool: [tool: ToolMode]
  showProxies: [visible: boolean]
  clear: []
  infer: []
  export: []
  copyImage: []
}>()
</script>

<template>
  <div class="toolbar">
    <button type="button" :class="{ active: tool === 'draw' }" title="Draw (D)" @click="emit('tool', 'draw')">
      <Spline :size="16" :stroke-width="1.5" />
      Draw
    </button>
    <button type="button" :class="{ active: tool === 'pen' }" title="Pen (P)" @click="emit('tool', 'pen')">
      <PenTool :size="16" :stroke-width="1.5" />
      Pen
    </button>
    <button type="button" :class="{ active: tool === 'edit' }" :disabled="!canEdit" title="Edit trajectory (V)" @click="emit('tool', 'edit')">
      <MousePointer2 :size="16" :stroke-width="1.5" />
      Edit
    </button>
    <button type="button" :class="{ active: tool === 'hand' }" title="Pan (H)" @click="emit('tool', 'hand')">
      <Hand :size="16" :stroke-width="1.5" />
      Hand
    </button>
    <span class="divider"></span>
    <button type="button" class="infer-primary" :disabled="!canInfer" @click="emit('infer')">
      <Send :size="16" :stroke-width="1.5" />
      Infer
    </button>
    <button
      type="button"
      :class="{ active: showProxies }"
      :disabled="!canEdit"
      title="Toggle 3D scene proxies visibility"
      @click="emit('showProxies', !showProxies)"
    >
      <Eye v-if="showProxies" :size="15" :stroke-width="1.5" />
      <EyeOff v-else :size="15" :stroke-width="1.5" />
      Proxies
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
