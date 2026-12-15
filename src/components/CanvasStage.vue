<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ImagePlus } from 'lucide-vue-next'
import { clampPoint, dist } from '../domain/smooth'
import type { Point2D } from '../domain/types'

const props = defineProps<{
  imageUrl: string | null
  stroke: Point2D[] | null
}>()

const emit = defineEmits<{
  requestImport: []
  importFile: [file: File]
  commit: [points: Point2D[]]
  zoom: [zoom: number]
}>()

const stageEl = ref<HTMLElement | null>(null)
const frameEl = ref<HTMLElement | null>(null)
const stageW = ref(0)
const stageH = ref(0)
const natW = ref(0)
const natH = ref(0)
const view = ref({ x: 0, y: 0, scale: 1 })
const drawing = ref<Point2D[] | null>(null)

type Drag = { kind: 'draw'; pointerId: number } | { kind: 'pan'; pointerId: number; x: number; y: number }
let drag: Drag | null = null
let observer: ResizeObserver | undefined

onMounted(() => {
  observer = new ResizeObserver(() => {
    if (!stageEl.value) return
    stageW.value = stageEl.value.clientWidth
    stageH.value = stageEl.value.clientHeight
  })
  if (stageEl.value) observer.observe(stageEl.value)
})

onBeforeUnmount(() => observer?.disconnect())

watch(
  () => props.imageUrl,
  (url) => {
    view.value = { x: 0, y: 0, scale: 1 }
    natW.value = 0
    natH.value = 0
    drawing.value = null
    emit('zoom', 1)
    if (!url) return
    const image = new Image()
    image.onload = () => {
      if (props.imageUrl !== url) return
      natW.value = image.naturalWidth
      natH.value = image.naturalHeight
    }
    image.src = url
  },
)

const frame = computed(() => {
  if (!natW.value || !stageW.value) return null
  const base = Math.min(stageW.value / natW.value, stageH.value / natH.value)
  const width = natW.value * base * view.value.scale
  const height = natH.value * base * view.value.scale
  return {
    width,
    height,
    left: (stageW.value - width) / 2 + view.value.x,
    top: (stageH.value - height) / 2 + view.value.y,
  }
})

const visible = computed(() => drawing.value ?? props.stroke)
const strokeWidth = computed(() => Math.max(natW.value, natH.value) * 0.0045)

function eventToNorm(event: PointerEvent): Point2D | null {
  const box = frameEl.value?.getBoundingClientRect()
  if (!box || box.width === 0) return null
  return { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height }
}

function inside(point: Point2D) {
  return point.x >= 0 && point.y >= 0 && point.x <= 1 && point.y <= 1
}

function capture(event: PointerEvent) {
  try {
    stageEl.value?.setPointerCapture(event.pointerId)
  } catch {
    // The pointer can already be gone; later moves are still delivered to the stage.
  }
}

function onPointerDown(event: PointerEvent) {
  if (!props.imageUrl || event.button !== 0) return
  const norm = eventToNorm(event)
  const onImage = norm != null && inside(norm)
  if (!onImage || !norm) {
    drag = { kind: 'pan', pointerId: event.pointerId, x: event.clientX, y: event.clientY }
    capture(event)
    return
  }
  drawing.value = [clampPoint(norm)]
  drag = { kind: 'draw', pointerId: event.pointerId }
  capture(event)
}

function onPointerMove(event: PointerEvent) {
  const active = drag
  if (!active || active.pointerId !== event.pointerId) return
  if (active.kind === 'pan') {
    view.value = {
      ...view.value,
      x: view.value.x + event.clientX - active.x,
      y: view.value.y + event.clientY - active.y,
    }
    drag = { ...active, x: event.clientX, y: event.clientY }
    return
  }
  const norm = eventToNorm(event)
  if (!norm) return
  const point = clampPoint(norm)
  const points = drawing.value ?? []
  if (points.length === 0 || dist(points[points.length - 1], point) >= 0.002) drawing.value = [...points, point]
}

function onPointerUp(event: PointerEvent) {
  if (!drag || drag.pointerId !== event.pointerId) return
  if (drag.kind === 'draw') {
    const points = drawing.value ?? []
    drawing.value = null
    if (points.length >= 2) emit('commit', points)
  }
  drag = null
}

function onWheel(event: WheelEvent) {
  if (!frame.value || !stageEl.value || !natW.value) return
  const rect = stageEl.value.getBoundingClientRect()
  const cursorX = event.clientX - rect.left
  const cursorY = event.clientY - rect.top
  const normX = (cursorX - frame.value.left) / frame.value.width
  const normY = (cursorY - frame.value.top) / frame.value.height
  const scale = Math.min(8, Math.max(0.25, view.value.scale * Math.exp(-event.deltaY * 0.001)))
  const base = Math.min(stageW.value / natW.value, stageH.value / natH.value)
  const width = natW.value * base * scale
  const height = natH.value * base * scale
  view.value = {
    scale,
    x: cursorX - normX * width - (stageW.value - width) / 2,
    y: cursorY - normY * height - (stageH.value - height) / 2,
  }
  emit('zoom', scale)
}

function onDrop(event: DragEvent) {
  const file = event.dataTransfer?.files?.[0]
  if (file) emit('importFile', file)
}

function toPath(points: Point2D[]) {
  return points
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x * natW.value} ${point.y * natH.value}`)
    .join(' ')
}
</script>

<template>
  <div
    ref="stageEl"
    class="stage draw"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @wheel.prevent="onWheel"
    @dragover.prevent
    @drop.prevent="onDrop"
  >
    <button v-if="!imageUrl" type="button" class="empty" @click="emit('requestImport')">
      <ImagePlus :size="36" :stroke-width="1.5" />
      <span>Import an image</span>
    </button>
    <div
      v-else-if="frame"
      ref="frameEl"
      class="frame"
      :style="{ left: `${frame.left}px`, top: `${frame.top}px`, width: `${frame.width}px`, height: `${frame.height}px` }"
    >
      <img :src="imageUrl" alt="" draggable="false" />
      <svg v-if="natW && visible" :viewBox="`0 0 ${natW} ${natH}`">
        <path
          :d="toPath(visible)"
          fill="none"
          stroke="#3B6E8C"
          :stroke-width="strokeWidth"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </div>
  </div>
</template>
