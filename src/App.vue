<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import AssetPanel, { type SlideAsset } from './components/AssetPanel.vue'
import CanvasStage from './components/CanvasStage.vue'
import Toolbar from './components/Toolbar.vue'
import TopBar from './components/TopBar.vue'
import { fitBezier } from './domain/bezier'
import { cloneCanonical, parsePureIntents, syncAdjacentJunctions } from './domain/canonical'
import { compositePng } from './domain/composite'
import DevPanel, { type RightPanelTab } from './components/DevPanel.vue'
import { inferPure, inferStroke, LOCAL_MODEL_ID, MODEL_OPTIONS, type InferExchange } from './domain/infer'
import { convertCanonicalPosition, regularizeStrokeToCanonical } from './domain/regularize'
import { smoothStroke } from './domain/smooth'
import type { CanonicalSegment, InferMode, Point2D, PositionType, ToolMode } from './domain/types'
import { PROTOTYPE_ENABLED, runPrototypeInfer, type PrototypeChoice } from './experiment/prototype'

interface Slide extends SlideAsset {
  file: Blob
  knots: Point2D[] | null
}

const slides = ref<Slide[]>([])
const activeId = ref<string | null>(null)
const panelCollapsed = ref(false)
const devCollapsed = ref(true)
const rightTab = ref<RightPanelTab>('properties')
const selectedIndex = ref<number | null>(null)
const exchange = ref<InferExchange | null>(null)
const loading = ref(false)
const error = ref<string | null>(null)
const clearing = ref(false)
const zoom = ref(1)
const tool = ref<ToolMode>('draw')
const inferMode = ref<InferMode>(PROTOTYPE_ENABLED ? 'prototype' : 'pure')
const prototypeId = ref<PrototypeChoice>('auto')
const model = ref<string>(MODEL_OPTIONS.length > 1 ? MODEL_OPTIONS[1].id : LOCAL_MODEL_ID)
const thinking = ref(false)
const fileEl = ref<HTMLInputElement | null>(null)
const active = computed(() => slides.value.find((slide) => slide.id === activeId.value) ?? null)

let slideCount = 0

let requestId = 0
let pending: AbortController | null = null

function resetActiveDrawing() {
  const slide = active.value
  if (!slide) return
  slide.stroke = null
  slide.knots = null
  slide.spans = null
  slide.segments = null
  slide.canonical = null
  selectedIndex.value = null
  if (tool.value === 'edit') tool.value = 'draw'
}

function clearStroke() {
  if (!active.value?.stroke || clearing.value) {
    requestId += 1
    pending?.abort()
    pending = null
    resetActiveDrawing()
    loading.value = false
    error.value = null
    return
  }
  clearing.value = true
  window.setTimeout(() => {
    requestId += 1
    pending?.abort()
    pending = null
    resetActiveDrawing()
    loading.value = false
    error.value = null
    clearing.value = false
  }, 160)
}

function addFiles(files: File[]) {
  const images = files.filter((file) => file.type.startsWith('image/'))
  if (!images.length) return
  pending?.abort()
  loading.value = false
  error.value = null
  for (const file of images) {
    slideCount += 1
    const slide: Slide = {
      id: `slide-${slideCount}`,
      name: file.name,
      file,
      url: URL.createObjectURL(file),
      stroke: null,
      knots: null,
      spans: null,
      segments: null,
      canonical: null,
    }
    slides.value.push(slide)
    activeId.value = slide.id
    if (tool.value === 'edit') tool.value = 'draw'
  }
}

let copiedSlide: Slide | null = null

function duplicateSlide(source: Slide) {
  slideCount += 1
  const copy: Slide = {
    id: `slide-${slideCount}`,
    name: `${source.name} copy`,
    file: source.file,
    url: URL.createObjectURL(source.file),
    stroke: source.stroke?.map((point) => ({ ...point })) ?? null,
    knots: source.knots?.map((point) => ({ ...point })) ?? null,
    spans: source.spans?.map((span) => span.map((point) => ({ ...point }))) ?? null,
    segments: source.segments?.map((segment) => ({
      ...segment,
      targetAnchor: segment.targetAnchor ? { ...segment.targetAnchor } : undefined,
    })) ?? null,
    canonical: cloneCanonical(source.canonical),
  }
  const index = slides.value.findIndex((slide) => slide.id === source.id)
  slides.value.splice(index + 1, 0, copy)
  activeId.value = copy.id
}

function onCopy(event: ClipboardEvent) {
  if (!active.value) return
  copiedSlide = active.value
  event.preventDefault()
}

function onPaste(event: ClipboardEvent) {
  const images = [...(event.clipboardData?.files ?? [])].filter((file) => file.type.startsWith('image/'))
  if (images.length) {
    event.preventDefault()
    addFiles(images)
    return
  }
  if (!copiedSlide) return
  event.preventDefault()
  pending?.abort()
  loading.value = false
  error.value = null
  duplicateSlide(copiedSlide)
}

function removeSlide(id: string) {
  const index = slides.value.findIndex((slide) => slide.id === id)
  if (index < 0) return
  if (copiedSlide?.id === id) copiedSlide = null
  if (activeId.value === id) {
    pending?.abort()
    loading.value = false
    error.value = null
  }
  const [removed] = slides.value.splice(index, 1)
  URL.revokeObjectURL(removed.url)
  if (activeId.value === id) activeId.value = slides.value[index]?.id ?? slides.value[index - 1]?.id ?? null
}

function setTool(nextTool: ToolMode) {
  tool.value = nextTool
  if (nextTool === 'edit' && active.value?.canonical?.length) {
    rightTab.value = 'properties'
    devCollapsed.value = false
    if (selectedIndex.value === null) selectedIndex.value = 0
  }
}

function onSelectSegment(index: number | null) {
  selectedIndex.value = index
  if (index !== null && active.value?.canonical?.length) {
    if (tool.value !== 'edit') tool.value = 'edit'
    rightTab.value = 'properties'
    devCollapsed.value = false
  }
}

function onKeydown(event: KeyboardEvent) {
  const target = event.target as HTMLElement
  if (target.closest('input, textarea, select')) return
  if (!event.metaKey && !event.ctrlKey && !event.altKey) {
    const key = event.key.toLowerCase()
    if (key === 'v' && active.value?.canonical?.length) {
      setTool('edit')
      return
    }
    if (key === 'd') {
      setTool('draw')
      return
    }
    if (key === 'p') {
      setTool('pen')
      return
    }
    if (key === 'h') {
      setTool('hand')
      return
    }
  }
  if (event.key !== 'Backspace' && event.key !== 'Delete') return
  if (!activeId.value) return
  event.preventDefault()
  removeSlide(activeId.value)
}

function selectSlide(id: string) {
  if (id === activeId.value) return
  pending?.abort()
  loading.value = false
  error.value = null
  activeId.value = id
  selectedIndex.value = null
  const nextSlide = slides.value.find((s) => s.id === id)
  if (tool.value === 'edit' && !nextSlide?.canonical?.length) tool.value = 'draw'
}

function onFileChange(event: Event) {
  const files = [...((event.target as HTMLInputElement).files ?? [])]
  addFiles(files)
  if (fileEl.value) fileEl.value.value = ''
}

function onCommit(points: Point2D[]) {
  const slide = active.value
  if (!slide) return
  pending?.abort()
  loading.value = false
  const fitted = fitBezier(smoothStroke(points))
  if (fitted.curve.length < 2) {
    slide.stroke = null
    slide.knots = null
    slide.spans = null
    return
  }
  slide.stroke = fitted.curve
  slide.knots = fitted.knots
  slide.spans = fitted.spans
  slide.segments = null
  slide.canonical = null
  error.value = null
}

function onUpdateCanonical(next: CanonicalSegment[]) {
  const slide = active.value
  if (!slide) return
  slide.canonical = next
}

async function onChangePosition(payload: { index: number; position: PositionType }) {
  const slide = active.value
  if (!slide?.canonical || !slide.canonical[payload.index]) return
  const updated = await convertCanonicalPosition(slide.canonical[payload.index], payload.position, slide.file)
  const next = [...slide.canonical]
  next[payload.index] = updated
  slide.canonical = syncAdjacentJunctions(next, payload.index)
}

async function exportPng(copy: boolean) {
  const slide = active.value
  if (!slide) return
  try {
    const blob = await compositePng(slide.file, slide.stroke, slide.spans, slide.segments, slide.canonical)
    if (copy) {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      return
    }
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${slide.name.replace(/\.[^.]+$/, '') || 'stroke'}.png`
    link.click()
    URL.revokeObjectURL(url)
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : 'Could not export the image'
  }
}

async function infer() {
  const slide = active.value
  const mode = inferMode.value
  if (!slide?.stroke || loading.value) return
  if (mode === 'interactive' && !slide.knots) return
  const current = ++requestId
  const slideId = slide.id
  const controller = new AbortController()
  pending = controller
  const timeoutMs = model.value !== LOCAL_MODEL_ID && thinking.value ? 300_000 : 120_000
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs)
  loading.value = true
  error.value = null
  slide.segments = null
  slide.canonical = null
  try {
    if (PROTOTYPE_ENABLED && mode === 'prototype') {
      const result = await runPrototypeInfer(slide.file, slide.stroke, prototypeId.value)
      if (current !== requestId) return
      const target = slides.value.find((item) => item.id === slideId)
      if (target) {
        target.canonical = result.canonical
        selectedIndex.value = 0
        setTool('edit')
      }
      exchange.value = result.exchange
    } else if (mode === 'pure') {
      const result = await inferPure(slide.file, slide.stroke, controller.signal, model.value, thinking.value)
      if (current !== requestId) return
      exchange.value = result.exchange
      const intents = parsePureIntents(result.data)
      const canonical = await regularizeStrokeToCanonical(slide.stroke, intents, slide.file)
      if (current !== requestId) return
      const target = slides.value.find((item) => item.id === slideId)
      if (target) {
        target.canonical = canonical
        selectedIndex.value = 0
        setTool('edit')
      }
    } else {
      const result = await inferStroke(slide.file, slide.spans ?? [], slide.stroke, controller.signal, model.value, thinking.value)
      if (current !== requestId) return
      exchange.value = result.exchange
      const canonical = await regularizeStrokeToCanonical(slide.stroke, result.segments, slide.file)
      if (current !== requestId) return
      const target = slides.value.find((item) => item.id === slideId)
      if (target) {
        target.segments = result.segments
        target.canonical = canonical
        selectedIndex.value = 0
        setTool('edit')
      }
    }
  } catch (caught) {
    if (current !== requestId) return
    if (caught && typeof caught === 'object' && 'exchange' in caught) {
      exchange.value = (caught as { exchange: InferExchange }).exchange
      if (mode === 'pure') devCollapsed.value = false
    }
    error.value = controller.signal.aborted ? 'Inference timed out' : caught instanceof Error ? caught.message : 'Could not reach Qwen'
  } finally {
    window.clearTimeout(timeout)
    if (current === requestId) loading.value = false
  }
}

onMounted(() => {
  window.addEventListener('copy', onCopy)
  window.addEventListener('paste', onPaste)
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('copy', onCopy)
  window.removeEventListener('paste', onPaste)
  window.removeEventListener('keydown', onKeydown)
  for (const slide of slides.value) URL.revokeObjectURL(slide.url)
})
</script>

<template>
  <div class="app">
    <input ref="fileEl" type="file" accept="image/*" multiple hidden @change="onFileChange" />
    <TopBar :zoom="zoom" @import="fileEl?.click()" />
    <div class="workspace">
      <AssetPanel
        :slides="slides"
        :active-id="activeId"
        :collapsed="panelCollapsed"
        @select="selectSlide"
        @remove="removeSlide"
        @add="fileEl?.click()"
        @toggle="panelCollapsed = !panelCollapsed"
      />
      <div class="workspace-main">
        <CanvasStage
          :image-url="active?.url ?? null"
          :stroke="active?.stroke ?? null"
          :spans="active?.spans ?? null"
          :segments="active?.segments ?? null"
          :canonical="active?.canonical ?? null"
          :selected-index="selectedIndex"
          :loading="loading"
          :error="error"
          :clearing="clearing"
          :tool="tool"
          @request-import="fileEl?.click()"
          @import-file="addFiles([$event])"
          @commit="onCommit"
          @update-canonical="onUpdateCanonical"
          @select-segment="onSelectSegment"
          @zoom="zoom = $event"
        />
        <Toolbar
          :tool="tool"
          :infer-mode="inferMode"
          :prototype-id="prototypeId"
          :model="model"
          :models="MODEL_OPTIONS"
          :thinking="thinking"
          :can-edit="!!active?.canonical?.length"
          :can-clear="!!active?.stroke"
          :can-infer="!!active?.stroke && (inferMode !== 'interactive' || !!active?.knots) && !loading && !clearing"
          :can-export="!!active"
          @tool="setTool"
          @infer-mode="inferMode = $event"
          @prototype-id="prototypeId = $event"
          @model="model = $event"
          @thinking="thinking = $event"
          @infer="infer"
          @export="exportPng(false)"
          @copy-image="exportPng(true)"
          @clear="clearStroke"
        />
      </div>
      <DevPanel
        :collapsed="devCollapsed"
        :active-tab="rightTab"
        :image-url="active?.url ?? null"
        :exchange="exchange"
        :canonical="active?.canonical ?? null"
        :selected-index="selectedIndex"
        @toggle="devCollapsed = !devCollapsed"
        @tab="rightTab = $event"
        @select-segment="onSelectSegment"
        @change-position="onChangePosition"
        @update-canonical="onUpdateCanonical"
      />
    </div>
  </div>
</template>
