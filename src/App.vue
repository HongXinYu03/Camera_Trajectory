<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import AssetPanel, { type SlideAsset } from './components/AssetPanel.vue'
import CanvasStage from './components/CanvasStage.vue'
import Toolbar from './components/Toolbar.vue'
import TopBar from './components/TopBar.vue'
import { fitBezier } from './domain/bezier'
import { compositePng } from './domain/composite'
import DevPanel from './components/DevPanel.vue'
import { inferPure, inferStroke, type InferExchange } from './domain/infer'
import { smoothStroke } from './domain/smooth'
import type { InferMode, Point2D, ToolMode } from './domain/types'

interface Slide extends SlideAsset {
  file: Blob
  knots: Point2D[] | null
}

const slides = ref<Slide[]>([])
const activeId = ref<string | null>(null)
const panelCollapsed = ref(false)
const devCollapsed = ref(false)
const exchange = ref<InferExchange | null>(null)
const loading = ref(false)
const error = ref<string | null>(null)
const clearing = ref(false)
const zoom = ref(1)
const tool = ref<ToolMode>('draw')
const inferMode = ref<InferMode>('interactive')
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
    }
    slides.value.push(slide)
    activeId.value = slide.id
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

function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Backspace' && event.key !== 'Delete') return
  const target = event.target as HTMLElement
  if (target.closest('input, textarea')) return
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
  error.value = null
}

async function exportPng(copy: boolean) {
  const slide = active.value
  if (!slide) return
  try {
    const blob = await compositePng(slide.file, slide.stroke, slide.spans, slide.segments)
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
  const timeout = window.setTimeout(() => controller.abort(), 120_000)
  loading.value = true
  error.value = null
  if (mode === 'interactive') slide.segments = null
  try {
    if (mode === 'pure') {
      const result = await inferPure(slide.file, slide.stroke, controller.signal)
      if (current !== requestId) return
      exchange.value = result.exchange
      devCollapsed.value = false
    } else {
      const result = await inferStroke(slide.file, slide.spans ?? [], slide.stroke, controller.signal)
      if (current !== requestId) return
      exchange.value = result.exchange
      const target = slides.value.find((item) => item.id === slideId)
      if (target) target.segments = result.segments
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
          :loading="loading"
          :error="error"
          :clearing="clearing"
          :tool="tool"
          @request-import="fileEl?.click()"
          @import-file="addFiles([$event])"
          @commit="onCommit"
          @zoom="zoom = $event"
        />
        <Toolbar
          :tool="tool"
          :infer-mode="inferMode"
          :can-clear="!!active?.stroke"
          :can-infer="!!active?.stroke && (inferMode === 'pure' || !!active?.knots) && !loading && !clearing"
          :can-export="!!active"
          @tool="tool = $event"
          @infer-mode="inferMode = $event"
          @infer="infer"
          @export="exportPng(false)"
          @copy-image="exportPng(true)"
          @clear="clearStroke"
        />
      </div>
      <DevPanel :collapsed="devCollapsed" :image-url="active?.url ?? null" :exchange="exchange" @toggle="devCollapsed = !devCollapsed" />
    </div>
  </div>
</template>
