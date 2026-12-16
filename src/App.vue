<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import AssetPanel, { type SlideAsset } from './components/AssetPanel.vue'
import CanvasStage from './components/CanvasStage.vue'
import Toolbar from './components/Toolbar.vue'
import TopBar from './components/TopBar.vue'
import { fitBezier } from './domain/bezier'
import { inferStroke } from './domain/infer'
import { smoothStroke } from './domain/smooth'
import type { Point2D } from './domain/types'

interface Slide extends SlideAsset {
  file: Blob
  knots: Point2D[] | null
}

const slides = ref<Slide[]>([])
const activeId = ref<string | null>(null)
const panelCollapsed = ref(false)
const loading = ref(false)
const error = ref<string | null>(null)
const clearing = ref(false)
const zoom = ref(1)
const tool = ref<'draw' | 'hand'>('draw')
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

async function infer() {
  const slide = active.value
  if (!slide?.stroke || !slide.knots || loading.value) return
  const current = ++requestId
  const slideId = slide.id
  const controller = new AbortController()
  pending = controller
  const timeout = window.setTimeout(() => controller.abort(), 120_000)
  loading.value = true
  error.value = null
  slide.segments = null
  try {
    const next = await inferStroke(slide.file, slide.knots, slide.stroke, controller.signal)
    if (current !== requestId) return
    const target = slides.value.find((item) => item.id === slideId)
    if (target) target.segments = next
  } catch (caught) {
    if (current !== requestId) return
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
          :can-clear="!!active?.stroke"
          :can-infer="!!active?.stroke && !!active?.knots && !loading && !clearing"
          @tool="tool = $event"
          @infer="infer"
          @clear="clearStroke"
        />
      </div>
    </div>
  </div>
</template>
