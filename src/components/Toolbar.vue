<script setup lang="ts">
import { Brain, Clipboard, Download, Hand, MousePointer2, PenTool, Send, Spline, Trash2 } from 'lucide-vue-next'
import { LOCAL_MODEL_ID, type ModelOption } from '../domain/infer'
import type { InferMode, ToolMode } from '../domain/types'
import { PROTOTYPE_ENABLED, PROTOTYPE_OPTIONS, type PrototypeChoice } from '../experiment/prototype'

defineProps<{
  tool: ToolMode
  inferMode: InferMode
  prototypeId: PrototypeChoice
  model: string
  models: ModelOption[]
  thinking: boolean
  canEdit: boolean
  canClear: boolean
  canInfer: boolean
  canExport: boolean
}>()
const emit = defineEmits<{
  tool: [tool: ToolMode]
  inferMode: [mode: InferMode]
  prototypeId: [id: PrototypeChoice]
  model: [model: string]
  thinking: [enabled: boolean]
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
    <select
      v-if="!PROTOTYPE_ENABLED || inferMode !== 'prototype'"
      class="infer-mode"
      aria-label="Inference model"
      :value="model"
      @change="emit('model', ($event.target as HTMLSelectElement).value)"
    >
      <option v-for="item in models" :key="item.id" :value="item.id">{{ item.label }}</option>
      <option v-if="models.length === 1" disabled value="">API (configure .env.local)</option>
    </select>
    <select
      v-else
      class="infer-mode"
      aria-label="Prototype scene"
      :value="prototypeId"
      @change="emit('prototypeId', ($event.target as HTMLSelectElement).value as PrototypeChoice)"
    >
      <option v-for="item in PROTOTYPE_OPTIONS" :key="item.id" :value="item.id">{{ item.label }}</option>
    </select>
    <select
      class="infer-mode"
      aria-label="Inference mode"
      :value="inferMode"
      @change="emit('inferMode', ($event.target as HTMLSelectElement).value as InferMode)"
    >
      <option v-if="PROTOTYPE_ENABLED" value="prototype">Prototype</option>
      <option value="pure">Pure JSON</option>
      <option value="interactive">Interactive</option>
    </select>
    <button
      v-if="inferMode !== 'prototype' && model !== LOCAL_MODEL_ID"
      type="button"
      :class="{ active: thinking }"
      :aria-pressed="thinking"
      title="Toggle model thinking (slower when on)"
      @click="emit('thinking', !thinking)"
    >
      <Brain :size="16" :stroke-width="1.5" />
      Think
    </button>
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
