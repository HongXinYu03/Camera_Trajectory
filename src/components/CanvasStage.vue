<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ImagePlus } from 'lucide-vue-next'
import { mirrorHandle, samplePen } from '../domain/bezier'
import {
  moveSegmentEndpoint,
  POSITION_META,
  projectPointToRailT,
  sampleCanonicalSegment,
  sampleFollowActiveRail,
  sampleFollowRail,
  sampleOrbitSplit,
  segmentEndpoints,
  segmentTransitionBridge,
  syncAdjacentJunctions,
} from '../domain/canonical'
import { clamp01, clampPoint, dist } from '../domain/smooth'
import type {
  CanonicalOrbit,
  CanonicalSegment,
  MotionSegment,
  PenAnchor,
  Point2D,
  ToolMode,
} from '../domain/types'

const props = defineProps<{
  imageUrl: string | null
  stroke: Point2D[] | null
  spans: Point2D[][] | null
  segments: MotionSegment[] | null
  canonical: CanonicalSegment[] | null
  selectedIndex: number | null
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
    if (tool !== 'pen') {
      pen.value = []
      penCursor.value = null
      penPlacing.value = false
    }
    if (tool !== 'edit') {
      liveHud.value = null
    }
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
  updateCanonical: [segments: CanonicalSegment[]]
  selectSegment: [index: number | null]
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
const liveHud = ref<{ x: number; y: number; text: string } | null>(null)

type HandleDrag =
  | {
      kind: 'handle'
      pointerId: number
      segIndex: number
      handle: string
      anchorIndex?: number
      startNorm: Point2D
      initialSeg: CanonicalSegment
    }
  | { kind: 'junction'; pointerId: number; leftIndex: number }

type Drag =
  | { kind: 'draw'; pointerId: number }
  | { kind: 'pen'; pointerId: number }
  | { kind: 'pan'; pointerId: number; x: number; y: number }
  | HandleDrag

let drag: Drag | null = null
let observer: ResizeObserver | undefined

function onKey(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    if (props.tool === 'pen' && pen.value.length) {
      pen.value = []
      penCursor.value = null
    } else {
      emit('selectSegment', null)
    }
    return
  }
  if (props.tool === 'pen' && event.key === 'Enter') finishPen()
}

onMounted(() => {
  window.addEventListener('keydown', onKey)
  observer = new ResizeObserver(() => {
    if (!stageEl.value) return
    stageW.value = stageEl.value.clientWidth
    stageH.value = stageEl.value.clientHeight
  })
  if (stageEl.value) observer.observe(stageEl.value)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  observer?.disconnect()
})

watch(
  () => props.imageUrl,
  (url) => {
    view.value = { x: 0, y: 0, scale: 1 }
    natW.value = 0
    natH.value = 0
    drawing.value = null
    emit('selectSegment', null)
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
const strokeWidth = computed(() => Math.max(natW.value, natH.value) * 0.0046)
const hasCanonical = computed(() => !drawing.value && !!props.canonical?.length)
const isEditing = computed(() => props.tool === 'edit' && hasCanonical.value)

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
    // Pointer may already be released.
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

function startHandleDrag(event: PointerEvent, segIndex: number, handle: string, anchorIndex?: number) {
  if (props.tool !== 'edit' || event.button !== 0 || !props.canonical?.[segIndex]) return
  event.stopPropagation()
  emit('selectSegment', segIndex)
  const norm = eventToNorm(event) ?? { x: 0.5, y: 0.5 }
  const initialSeg = props.canonical[segIndex]

  // Shift+click on Orbit top handle flips clockwise/counter-clockwise direction
  if (event.shiftKey && initialSeg.position === 'Orbit' && handle === 'turns') {
    const next = [...props.canonical]
    next[segIndex] = { ...initialSeg, clockwise: !initialSeg.clockwise }
    emit('updateCanonical', syncAdjacentJunctions(next, segIndex))
    return
  }

  drag = {
    kind: 'handle',
    pointerId: event.pointerId,
    segIndex,
    handle,
    anchorIndex,
    startNorm: clampPoint(norm),
    initialSeg,
  }
  capture(event)
}

function startJunctionDrag(event: PointerEvent, leftIndex: number) {
  if (props.tool !== 'edit' || event.button !== 0) return
  event.stopPropagation()
  drag = { kind: 'junction', pointerId: event.pointerId, leftIndex }
  capture(event)
}

function selectSegment(event: PointerEvent, index: number) {
  if (props.tool !== 'edit') return
  event.stopPropagation()
  emit('selectSegment', index)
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
  if (props.tool === 'edit') {
    emit('selectSegment', null)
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

function applyHandleDrag(active: HandleDrag, norm: Point2D, event: PointerEvent) {
  if (!props.canonical) return
  const pt = clampPoint(norm)
  const next = [...props.canonical]

  if (active.kind === 'junction') {
    const i = active.leftIndex
    if (!next[i] || !next[i + 1]) return
    if (next[i + 1].position === 'Orbit') {
      next[i + 1] = moveSegmentEndpoint(next[i + 1], 'start', pt)
      const exactEntry = segmentEndpoints(next[i + 1]).start
      next[i] = moveSegmentEndpoint(next[i], 'end', exactEntry)
      const orb = next[i + 1]
      liveHud.value = {
        x: exactEntry.x,
        y: exactEntry.y,
        text: orb.position === 'Orbit' ? `沿螺旋滑动 · ${orb.turns.toFixed(2)}×` : '交界点',
      }
      const syncedLeft = syncAdjacentJunctions(next, i)
      emit('updateCanonical', syncAdjacentJunctions(syncedLeft, i + 1))
      return
    }
    if (next[i].position === 'Orbit') {
      next[i] = moveSegmentEndpoint(next[i], 'end', pt)
      const exactExit = segmentEndpoints(next[i]).end
      next[i + 1] = moveSegmentEndpoint(next[i + 1], 'start', exactExit)
      liveHud.value = { x: exactExit.x, y: exactExit.y, text: '沿环绕轨滑动' }
      const syncedLeft = syncAdjacentJunctions(next, i)
      emit('updateCanonical', syncAdjacentJunctions(syncedLeft, i + 1))
      return
    }
    next[i] = moveSegmentEndpoint(next[i], 'end', pt)
    next[i + 1] = moveSegmentEndpoint(next[i + 1], 'start', pt)
    const syncedLeft = syncAdjacentJunctions(next, i)
    liveHud.value = { x: pt.x, y: pt.y, text: '交界点' }
    emit('updateCanonical', syncAdjacentJunctions(syncedLeft, i + 1))
    return
  }

  const seg = next[active.segIndex]
  const init = active.initialSeg
  if (!seg) return

  switch (seg.position) {
    case 'Truck': {
      const freeTilt = event.altKey
      if (active.handle === 'start') {
        next[active.segIndex] = {
          ...seg,
          start: { x: pt.x, y: pt.y },
          end: { x: seg.end.x, y: freeTilt ? seg.end.y : pt.y },
        }
      } else if (active.handle === 'end') {
        next[active.segIndex] = {
          ...seg,
          start: { x: seg.start.x, y: freeTilt ? seg.start.y : pt.y },
          end: { x: pt.x, y: pt.y },
        }
      }
      liveHud.value = { x: pt.x, y: pt.y, text: freeTilt ? '自由倾角 (Alt)' : '水平平移' }
      break
    }
    case 'Pedestal': {
      const freeTilt = event.altKey
      if (active.handle === 'start') {
        next[active.segIndex] = {
          ...seg,
          start: { x: pt.x, y: pt.y },
          end: { x: freeTilt ? seg.end.x : pt.x, y: seg.end.y },
        }
      } else if (active.handle === 'end') {
        next[active.segIndex] = {
          ...seg,
          start: { x: freeTilt ? seg.start.x : pt.x, y: seg.start.y },
          end: { x: pt.x, y: pt.y },
        }
      }
      liveHud.value = { x: pt.x, y: pt.y, text: freeTilt ? '自由倾角 (Alt)' : '垂直升降' }
      break
    }
    case 'Dolly': {
      if (active.handle === 'start') next[active.segIndex] = { ...seg, start: pt }
      else if (active.handle === 'end') next[active.segIndex] = { ...seg, end: pt }
      liveHud.value = { x: pt.x, y: pt.y, text: active.handle === 'start' ? '近端' : '远端' }
      break
    }
    case 'Orbit': {
      const initOrbit = init.position === 'Orbit' ? init : seg
      if (active.handle === 'center') {
        next[active.segIndex] = { ...seg, center: pt, targetAnchor: pt }
        liveHud.value = { x: pt.x, y: pt.y, text: '对齐中心' }
      } else if (active.handle === 'radius') {
        if (event.shiftKey) {
          // Shift + drag right handle vertically -> adjust perspective flatness (ry)
          const dy = active.startNorm.y - pt.y
          const ry = Math.max(0.01, Math.min(0.24, initOrbit.ry + dy * 0.7))
          next[active.segIndex] = { ...seg, ry }
          liveHud.value = { x: pt.x, y: pt.y, text: `扁率 ${(ry / Math.max(0.01, seg.rx)).toFixed(2)} (Shift)` }
        } else {
          // Plain horizontal drag -> adjust radius (rx) cleanly keeping aspect ratio
          const rx = Math.max(0.024, Math.min(0.42, Math.abs(pt.x - seg.center.x)))
          const ratio = initOrbit.ry / Math.max(0.01, initOrbit.rx)
          const ry = Math.max(0.01, Math.min(0.24, rx * ratio))
          next[active.segIndex] = { ...seg, rx, ry }
          liveHud.value = { x: pt.x, y: pt.y, text: `半径 ${(rx * 100).toFixed(1)}%` }
        }
      } else if (active.handle === 'turns') {
        if (event.altKey) {
          // Alt + vertical drag -> lock height (rise), adjust coil density / turns in place!
          const dy = active.startNorm.y - pt.y
          const rawTurns = initOrbit.turns + dy * 14
          const turns = Math.max(0.5, Math.min(5.0, Math.round(rawTurns * 20) / 20))
          next[active.segIndex] = { ...seg, turns }
          liveHud.value = { x: pt.x, y: pt.y, text: `松紧 ${turns.toFixed(2)} 圈 (Alt)` }
        } else {
          // Plain vertical drag -> stretch/compress spiral height (rise), keeping turns intact like a spring
          const span = Math.max(0, Math.min(0.36, seg.center.y - seg.ry - pt.y))
          next[active.segIndex] = { ...seg, rise: span }
          liveHud.value = { x: pt.x, y: pt.y, text: `高度 ${(span * 100).toFixed(0)}% · ${seg.turns.toFixed(2)}×` }
        }
      }
      break
    }
    case 'Weave': {
      const initWeave = init.position === 'Weave' ? init : seg
      if (active.handle === 'start') {
        next[active.segIndex] = { ...seg, start: pt }
      } else if (active.handle === 'end') {
        next[active.segIndex] = { ...seg, end: pt }
      } else if (active.handle === 'peak0' || active.handle === 'peak1') {
        if (event.altKey) {
          // Alt + drag -> symmetric tightness scaling of both weave peaks
          const dx = pt.x - active.startNorm.x
          const dy = pt.y - active.startNorm.y
          const sign = active.handle === 'peak0' ? 1 : -1
          next[active.segIndex] = {
            ...seg,
            peaks: [
              clampPoint({ x: initWeave.peaks[0].x + dx * sign, y: initWeave.peaks[0].y + dy * sign }),
              clampPoint({ x: initWeave.peaks[1].x - dx * sign, y: initWeave.peaks[1].y - dy * sign }),
            ],
          }
          liveHud.value = { x: pt.x, y: pt.y, text: '对称幅度 (Alt)' }
        } else {
          next[active.segIndex] =
            active.handle === 'peak0'
              ? { ...seg, peaks: [pt, seg.peaks[1]] }
              : { ...seg, peaks: [seg.peaks[0], pt] }
          liveHud.value = { x: pt.x, y: pt.y, text: '穿行波峰' }
        }
      }
      break
    }
    case 'Path Follow': {
      if (seg.guideRail && seg.guideRail.length >= 2) {
        const rail = sampleFollowRail(seg)
        const [t0, t1] = seg.railRange ?? [0, 1]
        const proj = projectPointToRailT(rail, pt)
        if (active.handle === 'railStart') {
          const nextT0 = Math.min(proj.t, t1 - 0.05)
          next[active.segIndex] = { ...seg, railRange: [nextT0, t1] }
          liveHud.value = { x: pt.x, y: pt.y, text: `沿轨 ${Math.round(nextT0 * 100)}% → ${Math.round(t1 * 100)}%` }
        } else if (active.handle === 'railEnd') {
          const nextT1 = Math.max(proj.t, t0 + 0.05)
          next[active.segIndex] = { ...seg, railRange: [t0, nextT1] }
          liveHud.value = { x: pt.x, y: pt.y, text: `沿轨 ${Math.round(t0 * 100)}% → ${Math.round(nextT1 * 100)}%` }
        } else if (active.handle === 'railOffset') {
          if (event.altKey) {
            const clampedOffset = Math.max(-0.08, Math.min(0.08, proj.signedOffset))
            next[active.segIndex] = { ...seg, railOffset: clampedOffset }
            liveHud.value = {
              x: pt.x,
              y: pt.y,
              text: `平行偏移 ${clampedOffset >= 0 ? '+' : ''}${(clampedOffset * 100).toFixed(1)}% (Alt)`,
            }
          } else {
            // Plain drag on midpoint slides the entire active window [t0, t1] along the rail!
            const initFollow = init.position === 'Path Follow' ? init : seg
            const [it0, it1] = initFollow.railRange ?? [0, 1]
            const startProj = projectPointToRailT(rail, active.startNorm)
            const dt = proj.t - startProj.t
            const span = it1 - it0
            const nextT0 = Math.max(0, Math.min(1 - span, it0 + dt))
            const nextT1 = nextT0 + span
            next[active.segIndex] = { ...seg, railRange: [nextT0, nextT1] }
            liveHud.value = { x: pt.x, y: pt.y, text: `沿轨滑动 ${Math.round(nextT0 * 100)}% → ${Math.round(nextT1 * 100)}%` }
          }
        }
      } else if (active.handle === 'anchor' && typeof active.anchorIndex === 'number') {
        const anchors = seg.anchors.map((a, idx) => (idx === active.anchorIndex ? pt : a))
        next[active.segIndex] = { ...seg, anchors }
        liveHud.value = { x: pt.x, y: pt.y, text: `路点 ${active.anchorIndex + 1}` }
      }
      break
    }
  }

  emit('updateCanonical', syncAdjacentJunctions(next, active.segIndex))
}

function onPointerMove(event: PointerEvent) {
  if (props.tool === 'pen') {
    const hover = eventToNorm(event)
    penCursor.value = hover && inside(hover) ? clampPoint(hover) : null
  }
  const active = drag
  if (!active || active.pointerId !== event.pointerId) return

  if (active.kind === 'handle' || active.kind === 'junction') {
    const norm = eventToNorm(event)
    if (norm) applyHandleDrag(active, norm, event)
    return
  }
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
  if (drag.kind === 'handle' || drag.kind === 'junction') liveHud.value = null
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

function dollyWedgePoints(start: Point2D, end: Point2D): string {
  const x1 = start.x * natW.value
  const y1 = start.y * natH.value
  const x2 = end.x * natW.value
  const y2 = end.y * natH.value
  const dx = x2 - x1
  const dy = y2 - y1
  const len = Math.hypot(dx, dy) || 1
  const nx = -dy / len
  const ny = dx / len
  const w1 = strokeWidth.value * 1.15
  const w2 = strokeWidth.value * 0.3
  return `${x1 + nx * w1},${y1 + ny * w1} ${x1 - nx * w1},${y1 - ny * w1} ${x2 - nx * w2},${y2 - ny * w2} ${x2 + nx * w2},${y2 + ny * w2}`
}

function chevronAt(from: Point2D, to: Point2D, t: number, sizeFactor = 1.6): string {
  const x1 = from.x * natW.value
  const y1 = from.y * natH.value
  const x2 = to.x * natW.value
  const y2 = to.y * natH.value
  const dx = x2 - x1
  const dy = y2 - y1
  const len = Math.hypot(dx, dy) || 1
  const ux = dx / len
  const uy = dy / len
  const nx = -uy
  const ny = ux
  const px = x1 + dx * t
  const py = y1 + dy * t
  const sz = strokeWidth.value * sizeFactor
  const bx = px - ux * sz
  const by = py - uy * sz
  return `${bx + nx * sz * 0.72},${by + ny * sz * 0.72} ${px},${py} ${bx - nx * sz * 0.72},${by - ny * sz * 0.72}`
}

function lockTicks(from: Point2D, to: Point2D): { x1: number; y1: number; x2: number; y2: number }[] {
  const x1 = from.x * natW.value
  const y1 = from.y * natH.value
  const x2 = to.x * natW.value
  const y2 = to.y * natH.value
  const dx = x2 - x1
  const dy = y2 - y1
  const len = Math.hypot(dx, dy) || 1
  // Pick a consistent upward/rightward normal
  let nx = -dy / len
  let ny = dx / len
  if (Math.abs(dx) >= Math.abs(dy) && ny > 0) {
    nx = -nx
    ny = -ny
  } else if (Math.abs(dy) > Math.abs(dx) && nx < 0) {
    nx = -nx
    ny = -ny
  }
  const tickLen = strokeWidth.value * 2.6
  return [0.28, 0.5, 0.72].map((t) => {
    const px = x1 + dx * t
    const py = y1 + dy * t
    return { x1: px, y1: py, x2: px + nx * tickLen, y2: py + ny * tickLen }
  })
}

function polylineChevrons(points: Point2D[], count = 2): string[] {
  if (points.length < 3) return []
  const out: string[] = []
  for (let i = 1; i <= count; i++) {
    const idx = Math.min(points.length - 2, Math.max(1, Math.floor((i / (count + 1)) * (points.length - 1))))
    out.push(chevronAt(points[idx - 1], points[idx + 1], 0.5, 1.45))
  }
  return out
}

function orbitTopHandleY(seg: CanonicalOrbit): number {
  return clamp01(seg.center.y - seg.rise - seg.ry) * natH.value
}

function canonicalMid(seg: CanonicalSegment): Point2D {
  const pts = sampleCanonicalSegment(seg)
  if (!pts.length) return { x: 0.5, y: 0.5 }
  return pts[Math.floor(pts.length / 2)]
}

const junctions = computed(() => {
  if (!props.canonical || props.canonical.length < 2) return []
  const list: { leftIndex: number; point: Point2D }[] = []
  for (let i = 0; i < props.canonical.length - 1; i++) {
    const aEnd = segmentEndpoints(props.canonical[i]).end
    const bStart = segmentEndpoints(props.canonical[i + 1]).start
    if (dist(aEnd, bStart) <= 0.004) {
      list.push({ leftIndex: i, point: aEnd })
    }
  }
  return list
})

const transitionBridges = computed(() => {
  if (!props.canonical || props.canonical.length < 2) return []
  const out: { key: string; points: Point2D[]; color: string }[] = []
  for (let i = 0; i < props.canonical.length - 1; i++) {
    const bridge = segmentTransitionBridge(props.canonical[i], props.canonical[i + 1])
    if (bridge) {
      out.push({
        key: `bridge-${i}`,
        points: bridge,
        color: POSITION_META[props.canonical[i + 1].position].color,
      })
    }
  }
  return out
})

const startEndMarkers = computed(() => {
  if (!props.canonical?.length) return null
  const first = segmentEndpoints(props.canonical[0]).start
  const last = segmentEndpoints(props.canonical[props.canonical.length - 1]).end
  return { start: first, end: last }
})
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
        <!-- Canonical Standardized Strokes -->
        <template v-if="hasCanonical && canonical">
          <g class="stroke-color on">
            <!-- Smooth G1 transition bridges whenever two constrained proxies separate in 2D -->
            <template v-for="bridge in transitionBridges" :key="bridge.key">
              <path
                :d="toPath(bridge.points)"
                fill="none"
                stroke="rgba(255,255,255,0.82)"
                :stroke-width="strokeWidth * 1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
              <path
                :d="toPath(bridge.points)"
                fill="none"
                :stroke="bridge.color"
                :stroke-width="strokeWidth * 0.9"
                :stroke-dasharray="`${strokeWidth * 1.8} ${strokeWidth * 1.1}`"
                stroke-linecap="round"
                stroke-linejoin="round"
                opacity="0.88"
              />
            </template>
            <template v-for="(seg, index) in canonical" :key="seg.id">
              <!-- Orbit: back dashed / front solid 3D perspective ellipse/spiral + explicit geometric subject proxy -->
              <g v-if="seg.position === 'Orbit'" class="canonical-seg" :class="{ selected: selectedIndex === index }">
                <!-- Explicit Orbit Subject Proxy (always anchored visually on the target object) -->
                <g class="orbit-proxy" :opacity="isEditing && selectedIndex === index ? 0.95 : 0.72">
                  <!-- Base footprint ring on subject -->
                  <ellipse
                    :cx="seg.center.x * natW"
                    :cy="seg.center.y * natH"
                    :rx="Math.max(strokeWidth * 2.2, seg.rx * natW * 0.36)"
                    :ry="Math.max(strokeWidth * 1.1, seg.ry * natH * 0.42)"
                    fill="rgba(196, 109, 59, 0.14)"
                    :stroke="POSITION_META.Orbit.color"
                    :stroke-width="strokeWidth * 0.42"
                    :stroke-dasharray="`${strokeWidth * 1.1} ${strokeWidth * 0.9}`"
                  />
                  <!-- Vertical axis line for rising helical/columnar Orbit proxy (e.g., lamppost) -->
                  <line
                    v-if="seg.rise > 0.015"
                    :x1="seg.center.x * natW"
                    :y1="seg.center.y * natH"
                    :x2="seg.center.x * natW"
                    :y2="orbitTopHandleY(seg)"
                    :stroke="POSITION_META.Orbit.color"
                    :stroke-width="strokeWidth * 0.42"
                    :stroke-dasharray="`${strokeWidth * 1.2} ${strokeWidth}`"
                  />
                  <!-- Subtle target reticle crosshair at subject center -->
                  <line
                    :x1="seg.center.x * natW - strokeWidth * 1.9"
                    :y1="seg.center.y * natH"
                    :x2="seg.center.x * natW + strokeWidth * 1.9"
                    :y2="seg.center.y * natH"
                    :stroke="POSITION_META.Orbit.color"
                    :stroke-width="strokeWidth * 0.38"
                  />
                  <line
                    :x1="seg.center.x * natW"
                    :y1="seg.center.y * natH - strokeWidth * 1.9"
                    :x2="seg.center.x * natW"
                    :y2="seg.center.y * natH + strokeWidth * 1.9"
                    :stroke="POSITION_META.Orbit.color"
                    :stroke-width="strokeWidth * 0.38"
                  />
                  <circle
                    :cx="seg.center.x * natW"
                    :cy="seg.center.y * natH"
                    :r="strokeWidth * 0.85"
                    :fill="POSITION_META.Orbit.color"
                    stroke="rgba(255,255,255,0.9)"
                    :stroke-width="strokeWidth * 0.38"
                  />
                </g>
                <template v-for="(pathPts, pIdx) in sampleOrbitSplit(seg).back" :key="`b-${pIdx}`">
                  <path
                    :d="toPath(pathPts)"
                    fill="none"
                    stroke="rgba(255,255,255,0.72)"
                    :stroke-width="strokeWidth * 1.6"
                    stroke-linecap="round"
                  />
                  <path
                    :d="toPath(pathPts)"
                    fill="none"
                    :stroke="POSITION_META.Orbit.color"
                    :stroke-width="strokeWidth * 0.85"
                    :stroke-dasharray="`${strokeWidth * 1.8} ${strokeWidth * 1.4}`"
                    stroke-linecap="round"
                    opacity="0.62"
                  />
                </template>
                <template v-for="(pathPts, pIdx) in sampleOrbitSplit(seg).front" :key="`f-${pIdx}`">
                  <path
                    :d="toPath(pathPts)"
                    fill="none"
                    stroke="rgba(255,255,255,0.85)"
                    :stroke-width="strokeWidth * 1.9"
                    stroke-linecap="round"
                  />
                  <path
                    :d="toPath(pathPts)"
                    fill="none"
                    :stroke="POSITION_META.Orbit.color"
                    :stroke-width="strokeWidth * 1.1"
                    stroke-linecap="round"
                  />
                </template>
                <!-- Hit target -->
                <path
                  :d="toPath(sampleCanonicalSegment(seg))"
                  fill="none"
                  stroke="transparent"
                  :stroke-width="strokeWidth * 5"
                  class="seg-hit"
                  @pointerdown="selectSegment($event, index)"
                />
              </g>

              <!-- Dolly: perspective tapered wedge -->
              <g v-else-if="seg.position === 'Dolly'" class="canonical-seg" :class="{ selected: selectedIndex === index }">
                <line
                  :x1="seg.start.x * natW"
                  :y1="seg.start.y * natH"
                  :x2="seg.end.x * natW"
                  :y2="seg.end.y * natH"
                  stroke="rgba(255,255,255,0.82)"
                  :stroke-width="strokeWidth * 2.2"
                  stroke-linecap="round"
                />
                <polygon :points="dollyWedgePoints(seg.start, seg.end)" :fill="POSITION_META.Dolly.color" />
                <template v-if="seg.orientation === 'Forward'">
                  <polyline
                    v-for="t in [0.35, 0.62, 0.84]"
                    :key="t"
                    :points="chevronAt(seg.start, seg.end, t, 1.8 - t * 0.7)"
                    fill="none"
                    :stroke="POSITION_META.Dolly.color"
                    :stroke-width="strokeWidth * 0.65"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </template>
                <circle
                  v-else-if="seg.orientation === 'Aim'"
                  :cx="(seg.targetAnchor ?? seg.end).x * natW"
                  :cy="(seg.targetAnchor ?? seg.end).y * natH"
                  :r="strokeWidth * 2.1"
                  fill="none"
                  :stroke="POSITION_META.Dolly.color"
                  :stroke-width="strokeWidth * 0.45"
                  :stroke-dasharray="`${strokeWidth} ${strokeWidth * 0.8}`"
                />
                <line
                  :x1="seg.start.x * natW"
                  :y1="seg.start.y * natH"
                  :x2="seg.end.x * natW"
                  :y2="seg.end.y * natH"
                  stroke="transparent"
                  :stroke-width="strokeWidth * 5"
                  class="seg-hit"
                  @pointerdown="selectSegment($event, index)"
                />
              </g>

              <!-- Truck & Pedestal: clean regularized straight line -->
              <g
                v-else-if="seg.position === 'Truck' || seg.position === 'Pedestal'"
                class="canonical-seg"
                :class="{ selected: selectedIndex === index }"
              >
                <line
                  :x1="seg.start.x * natW"
                  :y1="seg.start.y * natH"
                  :x2="seg.end.x * natW"
                  :y2="seg.end.y * natH"
                  stroke="rgba(255,255,255,0.84)"
                  :stroke-width="strokeWidth * 1.9"
                  stroke-linecap="round"
                />
                <line
                  :x1="seg.start.x * natW"
                  :y1="seg.start.y * natH"
                  :x2="seg.end.x * natW"
                  :y2="seg.end.y * natH"
                  :stroke="POSITION_META[seg.position].color"
                  :stroke-width="strokeWidth * 1.05"
                  stroke-linecap="round"
                />
                <polyline
                  :points="chevronAt(seg.start, seg.end, 0.92, 1.75)"
                  fill="none"
                  :stroke="POSITION_META[seg.position].color"
                  :stroke-width="strokeWidth * 0.72"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
                <!-- Embedded Lock ticks -->
                <template v-if="seg.orientation === 'Lock'">
                  <line
                    v-for="(tick, tIdx) in lockTicks(seg.start, seg.end)"
                    :key="tIdx"
                    :x1="tick.x1"
                    :y1="tick.y1"
                    :x2="tick.x2"
                    :y2="tick.y2"
                    :stroke="POSITION_META[seg.position].color"
                    :stroke-width="strokeWidth * 0.45"
                    stroke-linecap="round"
                    opacity="0.78"
                  />
                </template>
                <!-- Embedded Aim gaze cue -->
                <template v-else-if="seg.orientation === 'Aim' && seg.targetAnchor">
                  <line
                    :x1="((seg.start.x + seg.end.x) / 2) * natW"
                    :y1="((seg.start.y + seg.end.y) / 2) * natH"
                    :x2="seg.targetAnchor.x * natW"
                    :y2="seg.targetAnchor.y * natH"
                    :stroke="POSITION_META[seg.position].color"
                    :stroke-width="strokeWidth * 0.42"
                    :stroke-dasharray="`${strokeWidth * 1.2} ${strokeWidth * 1.1}`"
                    opacity="0.78"
                  />
                  <circle
                    :cx="seg.targetAnchor.x * natW"
                    :cy="seg.targetAnchor.y * natH"
                    :r="strokeWidth * 0.85"
                    :fill="POSITION_META[seg.position].color"
                    stroke="rgba(255,255,255,0.85)"
                    :stroke-width="strokeWidth * 0.35"
                  />
                </template>
                <line
                  :x1="seg.start.x * natW"
                  :y1="seg.start.y * natH"
                  :x2="seg.end.x * natW"
                  :y2="seg.end.y * natH"
                  stroke="transparent"
                  :stroke-width="strokeWidth * 5"
                  class="seg-hit"
                  @pointerdown="selectSegment($event, index)"
                />
              </g>

              <!-- Weave & Follow: smooth spline with halo casing + flow chevrons -->
              <g v-else class="canonical-seg" :class="{ selected: selectedIndex === index }">
                <!-- Scene Object Proxy: crisp highlight strictly hugging the curb / road element itself -->
                <template v-if="seg.position === 'Path Follow' && seg.guideRail?.length">
                  <!-- Full underlying object edge (subtle dashed contour) -->
                  <path
                    :d="toPath(sampleFollowRail(seg))"
                    fill="none"
                    :stroke="isEditing && selectedIndex === index ? 'rgba(245, 158, 11, 0.45)' : 'rgba(245, 158, 11, 0.25)'"
                    :stroke-width="strokeWidth * 0.75"
                    :stroke-dasharray="`${strokeWidth * 1.6} ${strokeWidth * 1.4}`"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                  <!-- Active followed span strictly ON the curb/road object -->
                  <path
                    :d="toPath(sampleFollowActiveRail(seg))"
                    fill="none"
                    :stroke="isEditing && selectedIndex === index ? 'rgba(251, 191, 36, 0.35)' : 'rgba(251, 191, 36, 0.2)'"
                    :stroke-width="strokeWidth * 1.9"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                  <path
                    :d="toPath(sampleFollowActiveRail(seg))"
                    fill="none"
                    stroke="#F59E0B"
                    :stroke-width="strokeWidth * 0.72"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                  <!-- Delicate link lines when camera path is offset parallel to the curb proxy -->
                  <template v-if="Math.abs(seg.railOffset ?? 0) > 0.004">
                    <line
                      :x1="sampleFollowActiveRail(seg)[0].x * natW"
                      :y1="sampleFollowActiveRail(seg)[0].y * natH"
                      :x2="segmentEndpoints(seg).start.x * natW"
                      :y2="segmentEndpoints(seg).start.y * natH"
                      stroke="#F59E0B"
                      :stroke-width="strokeWidth * 0.35"
                      :stroke-dasharray="`${strokeWidth} ${strokeWidth}`"
                      opacity="0.7"
                    />
                    <line
                      :x1="sampleFollowActiveRail(seg)[sampleFollowActiveRail(seg).length - 1].x * natW"
                      :y1="sampleFollowActiveRail(seg)[sampleFollowActiveRail(seg).length - 1].y * natH"
                      :x2="segmentEndpoints(seg).end.x * natW"
                      :y2="segmentEndpoints(seg).end.y * natH"
                      stroke="#F59E0B"
                      :stroke-width="strokeWidth * 0.35"
                      :stroke-dasharray="`${strokeWidth} ${strokeWidth}`"
                      opacity="0.7"
                    />
                  </template>
                </template>
                <path
                  :d="toPath(sampleCanonicalSegment(seg))"
                  fill="none"
                  stroke="rgba(255,255,255,0.84)"
                  :stroke-width="strokeWidth * 1.9"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
                <path
                  :d="toPath(sampleCanonicalSegment(seg))"
                  fill="none"
                  :stroke="POSITION_META[seg.position].color"
                  :stroke-width="strokeWidth * 1.05"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
                <polyline
                  v-for="(pts, cIdx) in polylineChevrons(sampleCanonicalSegment(seg), 2)"
                  :key="cIdx"
                  :points="pts"
                  fill="none"
                  :stroke="POSITION_META[seg.position].color"
                  :stroke-width="strokeWidth * 0.65"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
                <template v-if="seg.orientation === 'Aim' && seg.targetAnchor">
                  <line
                    :x1="canonicalMid(seg).x * natW"
                    :y1="canonicalMid(seg).y * natH"
                    :x2="seg.targetAnchor.x * natW"
                    :y2="seg.targetAnchor.y * natH"
                    :stroke="POSITION_META[seg.position].color"
                    :stroke-width="strokeWidth * 0.42"
                    :stroke-dasharray="`${strokeWidth * 1.2} ${strokeWidth * 1.1}`"
                    opacity="0.75"
                  />
                  <circle
                    :cx="seg.targetAnchor.x * natW"
                    :cy="seg.targetAnchor.y * natH"
                    :r="strokeWidth * 0.85"
                    :fill="POSITION_META[seg.position].color"
                    stroke="rgba(255,255,255,0.85)"
                    :stroke-width="strokeWidth * 0.35"
                  />
                </template>
                <path
                  :d="toPath(sampleCanonicalSegment(seg))"
                  fill="none"
                  stroke="transparent"
                  :stroke-width="strokeWidth * 5"
                  class="seg-hit"
                  @pointerdown="selectSegment($event, index)"
                />
              </g>

              <!-- Direct Manipulation Handles (shown only in Edit mode for selected segment) -->
              <g v-if="isEditing && selectedIndex === index" class="seg-handles">
                <template v-if="seg.position === 'Truck' || seg.position === 'Pedestal' || seg.position === 'Dolly'">
                  <circle
                    class="svg-handle"
                    :cx="seg.start.x * natW"
                    :cy="seg.start.y * natH"
                    :r="strokeWidth * 1.55"
                    fill="#fff"
                    :stroke="POSITION_META[seg.position].color"
                    :stroke-width="strokeWidth * 0.55"
                    @pointerdown="startHandleDrag($event, index, 'start')"
                  />
                  <circle
                    class="svg-handle"
                    :cx="seg.end.x * natW"
                    :cy="seg.end.y * natH"
                    :r="strokeWidth * 1.55"
                    fill="#fff"
                    :stroke="POSITION_META[seg.position].color"
                    :stroke-width="strokeWidth * 0.55"
                    @pointerdown="startHandleDrag($event, index, 'end')"
                  />
                </template>
                <template v-else-if="seg.position === 'Orbit'">
                  <line
                    :x1="seg.center.x * natW"
                    :y1="seg.center.y * natH"
                    :x2="seg.center.x * natW"
                    :y2="orbitTopHandleY(seg)"
                    :stroke="POSITION_META.Orbit.color"
                    :stroke-width="strokeWidth * 0.35"
                    :stroke-dasharray="`${strokeWidth} ${strokeWidth}`"
                    opacity="0.55"
                  />
                  <!-- Top vertical capsule handle: drag up/down for turns & spiral tightness -->
                  <rect
                    class="svg-handle"
                    :x="seg.center.x * natW - strokeWidth * 2.6"
                    :y="orbitTopHandleY(seg) - strokeWidth * 1.3"
                    :width="strokeWidth * 5.2"
                    :height="strokeWidth * 2.6"
                    :rx="strokeWidth * 1.3"
                    fill="#fff"
                    :stroke="POSITION_META.Orbit.color"
                    :stroke-width="strokeWidth * 0.5"
                    @pointerdown="startHandleDrag($event, index, 'turns')"
                  />
                  <!-- Right radius / flatness handle -->
                  <circle
                    class="svg-handle"
                    :cx="clamp01(seg.center.x + seg.rx) * natW"
                    :cy="seg.center.y * natH"
                    :r="strokeWidth * 1.55"
                    fill="#fff"
                    :stroke="POSITION_META.Orbit.color"
                    :stroke-width="strokeWidth * 0.55"
                    @pointerdown="startHandleDrag($event, index, 'radius')"
                  />
                  <!-- Center subject alignment handle -->
                  <circle
                    class="svg-handle"
                    :cx="seg.center.x * natW"
                    :cy="seg.center.y * natH"
                    :r="strokeWidth * 1.45"
                    fill="#fff"
                    :stroke="POSITION_META.Orbit.color"
                    :stroke-width="strokeWidth * 0.55"
                    @pointerdown="startHandleDrag($event, index, 'center')"
                  />
                </template>
                <template v-else-if="seg.position === 'Weave'">
                  <circle
                    class="svg-handle"
                    :cx="seg.start.x * natW"
                    :cy="seg.start.y * natH"
                    :r="strokeWidth * 1.45"
                    fill="#fff"
                    :stroke="POSITION_META.Weave.color"
                    :stroke-width="strokeWidth * 0.5"
                    @pointerdown="startHandleDrag($event, index, 'start')"
                  />
                  <circle
                    class="svg-handle"
                    :cx="seg.peaks[0].x * natW"
                    :cy="seg.peaks[0].y * natH"
                    :r="strokeWidth * 1.55"
                    fill="#fff"
                    :stroke="POSITION_META.Weave.color"
                    :stroke-width="strokeWidth * 0.55"
                    @pointerdown="startHandleDrag($event, index, 'peak0')"
                  />
                  <circle
                    class="svg-handle"
                    :cx="seg.peaks[1].x * natW"
                    :cy="seg.peaks[1].y * natH"
                    :r="strokeWidth * 1.55"
                    fill="#fff"
                    :stroke="POSITION_META.Weave.color"
                    :stroke-width="strokeWidth * 0.55"
                    @pointerdown="startHandleDrag($event, index, 'peak1')"
                  />
                  <circle
                    class="svg-handle"
                    :cx="seg.end.x * natW"
                    :cy="seg.end.y * natH"
                    :r="strokeWidth * 1.45"
                    fill="#fff"
                    :stroke="POSITION_META.Weave.color"
                    :stroke-width="strokeWidth * 0.5"
                    @pointerdown="startHandleDrag($event, index, 'end')"
                  />
                </template>
                <template v-else-if="seg.position === 'Path Follow'">
                  <template v-if="seg.guideRail?.length">
                    <!-- Object-Proxy Start / End sliders right ON the highlighted curb/road proxy -->
                    <circle
                      class="svg-handle"
                      :cx="sampleFollowActiveRail(seg)[0].x * natW"
                      :cy="sampleFollowActiveRail(seg)[0].y * natH"
                      :r="strokeWidth * 1.55"
                      fill="#fff"
                      stroke="#F59E0B"
                      :stroke-width="strokeWidth * 0.6"
                      @pointerdown="startHandleDrag($event, index, 'railStart')"
                    />
                    <circle
                      class="svg-handle"
                      :cx="canonicalMid(seg).x * natW"
                      :cy="canonicalMid(seg).y * natH"
                      :r="strokeWidth * 1.25"
                      :fill="POSITION_META['Path Follow'].color"
                      stroke="#fff"
                      :stroke-width="strokeWidth * 0.5"
                      @pointerdown="startHandleDrag($event, index, 'railOffset')"
                    />
                    <circle
                      class="svg-handle"
                      :cx="sampleFollowActiveRail(seg)[sampleFollowActiveRail(seg).length - 1].x * natW"
                      :cy="sampleFollowActiveRail(seg)[sampleFollowActiveRail(seg).length - 1].y * natH"
                      :r="strokeWidth * 1.55"
                      fill="#fff"
                      stroke="#F59E0B"
                      :stroke-width="strokeWidth * 0.6"
                      @pointerdown="startHandleDrag($event, index, 'railEnd')"
                    />
                  </template>
                  <template v-else>
                    <circle
                      v-for="(anchor, aIdx) in seg.anchors"
                      :key="aIdx"
                      class="svg-handle"
                      :cx="anchor.x * natW"
                      :cy="anchor.y * natH"
                      :r="strokeWidth * 1.5"
                      fill="#fff"
                      :stroke="POSITION_META['Path Follow'].color"
                      :stroke-width="strokeWidth * 0.55"
                      @pointerdown="startHandleDrag($event, index, 'anchor', aIdx)"
                    />
                  </template>
                </template>
              </g>
            </template>

            <!-- Multi-segment shared junction handles (Edit mode only) -->
            <template v-if="isEditing">
              <rect
                v-for="junction in junctions"
                :key="`j-${junction.leftIndex}`"
                class="svg-handle"
                :x="junction.point.x * natW - strokeWidth * 1.35"
                :y="junction.point.y * natH - strokeWidth * 1.35"
                :width="strokeWidth * 2.7"
                :height="strokeWidth * 2.7"
                :rx="strokeWidth * 0.65"
                fill="#fff"
                stroke="#334155"
                :stroke-width="strokeWidth * 0.5"
                @pointerdown="startJunctionDrag($event, junction.leftIndex)"
              />
            </template>
          </g>
        </template>

        <!-- Pen tool preview -->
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

        <!-- Raw red stroke (dims away once canonicalized) -->
        <path
          v-if="visible"
          class="stroke-red"
          :class="{ dim: hasCanonical, breathe: loading && !hasCanonical }"
          :d="toPath(visible)"
          fill="none"
          stroke="#E23B3B"
          :stroke-width="strokeWidth"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>

      <!-- Minimal Start / End endpoint badges (no obstructing text pills on canvas) -->
      <template v-if="hasCanonical && startEndMarkers">
        <div
          class="endpoint-badge start"
          :style="{ left: `${startEndMarkers.start.x * 100}%`, top: `${startEndMarkers.start.y * 100}%` }"
        >
          S
        </div>
        <div
          class="endpoint-badge end"
          :style="{ left: `${startEndMarkers.end.x * 100}%`, top: `${startEndMarkers.end.y * 100}%` }"
        >
          E
        </div>
      </template>

      <!-- Live Drag HUD tooltip near cursor (appears only while actively dragging) -->
      <Transition name="hud">
        <div
          v-if="liveHud"
          class="live-hud"
          :style="{ left: `${liveHud.x * 100}%`, top: `${liveHud.y * 100}%` }"
        >
          {{ liveHud.text }}
        </div>
      </Transition>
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
