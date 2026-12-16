<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ImagePlus } from 'lucide-vue-next'
import { mirrorHandle, samplePen } from '../domain/bezier'
import { clampPoint, dist } from '../domain/smooth'
import type { MotionSegment, PenAnchor, Point2D, ToolMode } from '../domain/types'

const segmentColors = ['#3B6E8C', '#B86A45', '#3E7C6F', '#7B5B8C', '#A3843A', '#4E6E8C']

const props = defineProps<{
  imageUrl: string | null
  stroke: Point2D[] | null
  spans: Point2D[][] | null
  segments: MotionSegment[] | null
  loading: boolean
  error: string | null
  clearing: boolean
  tool: ToolMode
}>()

const barMode = ref<'off' | 'run' | 'done' | 'retract'>('off')
let barTimer = 0

watch(
  () => props.tool,
  (tool) => {
    if (tool === 'pen') return
    pen.value = []
    penCursor.value = null
    penPlacing.value = false
  },
)

watch(
  () => [props.loading, props.error] as const,
  ([loading, error]) => {
    window.clearTimeout(barTimer)
    if (loading) {
      barMode.value = 'run'
      return
    }
    if (error) {
      barMode.value = 'retract'
      barTimer = window.setTimeout(() => {
        if (!props.loading) barMode.value = 'off'
      }, 160)
      return
    }
    if (barMode.value === 'run' || barMode.value === 'done') {
      barMode.value = 'done'
      barTimer = window.setTimeout(() => {
        if (!props.loading && !props.error) barMode.value = 'off'
      }, 380)
    }
  },
)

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
const pen = ref<PenAnchor[]>([])
const penCursor = ref<Point2D | null>(null)
const penPlacing = ref(false)

type Drag = { kind: 'draw'; pointerId: number } | { kind: 'pen'; pointerId: number } | { kind: 'pan'; pointerId: number; x: number; y: number }
let drag: Drag | null = null
let observer: ResizeObserver | undefined

function onPenKey(event: KeyboardEvent) {
  if (props.tool !== 'pen') return
  if (event.key === 'Enter') finishPen()
  if (event.key === 'Escape') {
    pen.value = []
    penCursor.value = null
  }
}

onMounted(() => {
  window.addEventListener('keydown', onPenKey)
  observer = new ResizeObserver(() => {
    if (!stageEl.value) return
    stageW.value = stageEl.value.clientWidth
    stageH.value = stageEl.value.clientHeight
  })
  if (stageEl.value) observer.observe(stageEl.value)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onPenKey)
  observer?.disconnect()
})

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

const toolbarReserve = 72

function fitBase() {
  const usableHeight = Math.max(stageH.value - toolbarReserve, 1)
  return Math.min(stageW.value / natW.value, usableHeight / natH.value)
}

const frame = computed(() => {
  if (!natW.value || !stageW.value) return null
  const base = fitBase()
  const width = natW.value * base * view.value.scale
  const height = natH.value * base * view.value.scale
  return {
    width,
    height,
    left: (stageW.value - width) / 2 + view.value.x,
    top: view.value.y,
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

let lastPenClick = 0

function finishPen() {
  const anchors = pen.value
  pen.value = []
  penCursor.value = null
  penPlacing.value = false
  drag = null
  if (anchors.length >= 2) emit('commit', samplePen(anchors))
}

function onPointerDown(event: PointerEvent) {
  if (!props.imageUrl || event.button !== 0) return
  const norm = eventToNorm(event)
  const onImage = norm != null && inside(norm)
  if (props.tool === 'pen' && onImage && norm && performance.now() - lastPenClick < 280) {
    lastPenClick = 0
    finishPen()
    return
  }
  if (!onImage || !norm || props.tool === 'hand') {
    drag = { kind: 'pan', pointerId: event.pointerId, x: event.clientX, y: event.clientY }
    capture(event)
    return
  }
  if (props.tool === 'pen') {
    lastPenClick = performance.now()
    const point = clampPoint(norm)
    pen.value = [...pen.value, { point, handleIn: null, handleOut: null }]
    penPlacing.value = true
    drag = { kind: 'pen', pointerId: event.pointerId }
    capture(event)
    return
  }
  drawing.value = [clampPoint(norm)]
  drag = { kind: 'draw', pointerId: event.pointerId }
  capture(event)
}

function onPointerMove(event: PointerEvent) {
  if (props.tool === 'pen') {
    const hover = eventToNorm(event)
    penCursor.value = hover && inside(hover) ? clampPoint(hover) : null
  }
  const active = drag
  if (!active || active.pointerId !== event.pointerId) return
  if (active.kind === 'pen') {
    const norm = eventToNorm(event)
    if (!norm) return
    const point = clampPoint(norm)
    const anchors = pen.value
    const current = anchors[anchors.length - 1]
    if (!current || dist(current.point, point) < 0.01) return
    const handleOut = point
    pen.value = [...anchors.slice(0, -1), { ...current, handleOut, handleIn: mirrorHandle(current.point, handleOut) }]
    return
  }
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
  if (drag.kind === 'pen') penPlacing.value = false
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
  const base = fitBase()
  const width = natW.value * base * scale
  const height = natH.value * base * scale
  view.value = {
    scale,
    x: cursorX - normX * width - (stageW.value - width) / 2,
    y: cursorY - normY * height,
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

function segmentPoints(segment: MotionSegment): Point2D[] {
  const points: Point2D[] = []
  for (let index = segment.startIndex; index <= segment.endIndex; index++) {
    const span = props.spans?.[index]
    if (!span?.length) continue
    if (points.length === 0) points.push(...span)
    else points.push(...span.slice(1))
  }
  return points
}

function segmentPath(segment: MotionSegment) {
  return toPath(segmentPoints(segment))
}

function segmentMid(segment: MotionSegment) {
  const points = segmentPoints(segment)
  return points[Math.floor(points.length / 2)]
}
</script>

<template>
  <div
    ref="stageEl"
    class="stage"
    :class="tool"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @wheel.prevent="onWheel"
    @dragover.prevent
    @drop.prevent="onDrop"
  >
    <Transition name="empty">
      <button v-if="!imageUrl" type="button" class="empty" @click="emit('requestImport')">
        <ImagePlus :size="36" :stroke-width="1.5" />
        <span>Import an image</span>
      </button>
    </Transition>
    <div
      v-if="imageUrl && frame"
      ref="frameEl"
      class="frame"
      :style="{ left: `${frame.left}px`, top: `${frame.top}px`, width: `${frame.width}px`, height: `${frame.height}px` }"
    >
      <img :src="imageUrl" alt="" draggable="false" />
      <svg v-if="natW && (visible || pen.length)" :class="{ leaving: clearing }" :viewBox="`0 0 ${natW} ${natH}`">
        <template v-if="!drawing && segments && stroke">
          <g class="stroke-color" :class="{ on: true }">
          <template v-for="(segment, index) in segments" :key="index">
            <path
              :d="segmentPath(segment)"
              fill="none"
              :stroke="segmentColors[index % segmentColors.length]"
              :stroke-width="strokeWidth"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
            <line
              v-if="segment.orientation === 'Aim' && segment.targetAnchor && segmentMid(segment)"
              :x1="segmentMid(segment)!.x * natW"
              :y1="segmentMid(segment)!.y * natH"
              :x2="segment.targetAnchor.x * natW"
              :y2="segment.targetAnchor.y * natH"
              :stroke="segmentColors[index % segmentColors.length]"
              :stroke-width="strokeWidth * 0.55"
              stroke-dasharray="4 4"
            />
            <text
              v-if="segmentMid(segment)"
              :x="segmentMid(segment)!.x * natW"
              :y="segmentMid(segment)!.y * natH - strokeWidth * 3"
              text-anchor="middle"
              :fill="segmentColors[index % segmentColors.length]"
              :font-size="strokeWidth * 2.4"
            >
              {{ segment.position }}
            </text>
          </template>
          </g>
        </template>
        <g v-if="tool === 'pen' && pen.length">
          <path :d="toPath(samplePen(pen, penPlacing ? null : penCursor))" fill="none" stroke="#E23B3B" :stroke-width="strokeWidth" stroke-linecap="round" stroke-linejoin="round" />
          <template v-for="(anchor, index) in pen" :key="index">
            <line
              v-if="anchor.handleOut"
              :x1="anchor.point.x * natW"
              :y1="anchor.point.y * natH"
              :x2="anchor.handleOut.x * natW"
              :y2="anchor.handleOut.y * natH"
              stroke="#3B6E8C"
              :stroke-width="strokeWidth * 0.45"
            />
            <line
              v-if="anchor.handleIn"
              :x1="anchor.point.x * natW"
              :y1="anchor.point.y * natH"
              :x2="anchor.handleIn.x * natW"
              :y2="anchor.handleIn.y * natH"
              stroke="#3B6E8C"
              :stroke-width="strokeWidth * 0.45"
            />
            <circle v-if="anchor.handleOut" :cx="anchor.handleOut.x * natW" :cy="anchor.handleOut.y * natH" :r="strokeWidth * 0.9" fill="#fff" stroke="#3B6E8C" :stroke-width="strokeWidth * 0.4" />
            <circle v-if="anchor.handleIn" :cx="anchor.handleIn.x * natW" :cy="anchor.handleIn.y * natH" :r="strokeWidth * 0.9" fill="#fff" stroke="#3B6E8C" :stroke-width="strokeWidth * 0.4" />
            <circle :cx="anchor.point.x * natW" :cy="anchor.point.y * natH" :r="strokeWidth * 1.15" fill="#fff" stroke="#E23B3B" :stroke-width="strokeWidth * 0.45" />
          </template>
        </g>
        <path
          v-if="visible"
          class="stroke-red"
          :class="{ dim: !drawing && !!segments, breathe: loading && !segments }"
          :d="toPath(visible)"
          fill="none"
          stroke="#E23B3B"
          :stroke-width="strokeWidth"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </div>
    <div class="status-anchor">
      <Transition name="status">
        <div v-if="barMode !== 'off'" key="bar" class="infer-track" :class="barMode">
          <span v-if="barMode === 'run'" class="infer-glide" />
          <span v-else class="infer-fill" />
        </div>
        <p v-else-if="error" key="error" class="status fail">{{ error }}</p>
      </Transition>
    </div>
  </div>
</template>
