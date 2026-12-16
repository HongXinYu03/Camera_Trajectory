<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import CanvasStage from './components/CanvasStage.vue'
import Toolbar from './components/Toolbar.vue'
import TopBar from './components/TopBar.vue'
import { fitBezier } from './domain/bezier'
import { inferStroke } from './domain/infer'
import { smoothStroke } from './domain/smooth'
import type { MotionSegment, Point2D } from './domain/types'

const imageUrl = ref<string | null>(null)
const imageFile = ref<Blob | null>(null)
const stroke = ref<Point2D[] | null>(null)
const spans = ref<Point2D[][] | null>(null)
const segments = ref<MotionSegment[] | null>(null)
const loading = ref(false)
const error = ref<string | null>(null)
const clearing = ref(false)
const zoom = ref(1)
const fileEl = ref<HTMLInputElement | null>(null)

let requestId = 0
let pending: AbortController | null = null

function clearStroke() {
  if (!stroke.value || clearing.value) {
    requestId += 1
    pending?.abort()
    pending = null
    stroke.value = null
    spans.value = null
    segments.value = null
    loading.value = false
    error.value = null
    return
  }
  clearing.value = true
  window.setTimeout(() => {
    requestId += 1
    pending?.abort()
    pending = null
    stroke.value = null
    spans.value = null
    segments.value = null
    loading.value = false
    error.value = null
    clearing.value = false
  }, 160)
}

function useFile(file: File) {
  if (!file.type.startsWith('image/')) return
  if (imageUrl.value) URL.revokeObjectURL(imageUrl.value)
  imageUrl.value = URL.createObjectURL(file)
  imageFile.value = file
  clearStroke()
}

function onFileChange(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (file) useFile(file)
  if (fileEl.value) fileEl.value.value = ''
}

async function onCommit(points: Point2D[]) {
  const fitted = fitBezier(smoothStroke(points))
  stroke.value = fitted.curve.length >= 2 ? fitted.curve : null
  spans.value = fitted.spans
  segments.value = null
  error.value = null
  pending?.abort()
  if (!stroke.value || !imageFile.value) {
    loading.value = false
    return
  }
  const current = ++requestId
  const controller = new AbortController()
  pending = controller
  const timeout = window.setTimeout(() => controller.abort(), 120_000)
  loading.value = true
  try {
    const next = await inferStroke(imageFile.value, fitted.knots, fitted.curve, controller.signal)
    if (current !== requestId) return
    segments.value = next
  } catch (caught) {
    if (current !== requestId) return
    error.value = controller.signal.aborted ? 'Inference timed out' : caught instanceof Error ? caught.message : 'Could not reach Qwen'
  } finally {
    window.clearTimeout(timeout)
    if (current === requestId) loading.value = false
  }
}

onBeforeUnmount(() => {
  if (imageUrl.value) URL.revokeObjectURL(imageUrl.value)
})
</script>

<template>
  <div class="app">
    <input ref="fileEl" type="file" accept="image/*" hidden @change="onFileChange" />
    <TopBar :zoom="zoom" @import="fileEl?.click()" />
    <CanvasStage
      :image-url="imageUrl"
      :stroke="stroke"
      :spans="spans"
      :segments="segments"
      :loading="loading"
      :error="error"
      :clearing="clearing"
      @request-import="fileEl?.click()"
      @import-file="useFile"
      @commit="onCommit"
      @zoom="zoom = $event"
    />
    <Toolbar :can-clear="!!stroke" @clear="clearStroke" />
  </div>
</template>
