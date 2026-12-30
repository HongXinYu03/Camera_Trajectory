<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Box, ImagePlus, Plus, X } from 'lucide-vue-next'
import { mirrorHandle, samplePen } from '../domain/bezier'
import {
  inferAppendSegment,
  moveSegmentEndpoint,
  POSITION_META,
  projectPointToRailT,
  sampleCanonicalSegment,
  sampleFollowActiveRail,
  sampleFollowRail,
  sampleOrbitSplit,
  segmentEndpoints,
  segmentTransitionBridge,
  splitCanonicalSegment,
  syncAdjacentJunctions,
} from '../domain/canonical'
import { clamp01, clampPoint, dist } from '../domain/smooth'
import {
  getCompatibleProxyAnchors,
  snapPointToCompatibleProxy,
  type ProxyAnchor2D,
} from '../experiment/whitebox3d'
import type {
  CanonicalRadial,
  CanonicalSegment,
  MotionSegment,
  PenAnchor,
  Point2D,
  ToolMode,
  WhiteBoxOverlay,
} from '../domain/types'

const props = defineProps<{
  imageUrl: string | null
  stroke: Point2D[] | null
  spans: Point2D[][] | null
  segments: MotionSegment[] | null
  canonical: CanonicalSegment[] | null
  whiteboxOverlay?: WhiteBoxOverlay | null
  selectedIndex: number | null
  showProxies: boolean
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
  commitEdit: [editedIndices: number[]]
  selectSegment: [index: number | null]
  deleteSegment: [index: number]
  open3d: []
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
const extending = ref<Point2D[] | null>(null)
const isDraggingHandle = ref(false)
const snapCandidates = ref<ProxyAnchor2D[]>([])
const snappedNodeId = ref<string | null>(null)
const isLiveEditing = computed(() => isDraggingHandle.value || (props.loading && hasCanonical.value))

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
  | { kind: 'extend'; pointerId: number }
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
  { immediate: true },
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
  isDraggingHandle.value = true
  if (handle === 'center' && (initialSeg.position === 'Orbit' || initialSeg.position === 'Spiral') && props.whiteboxOverlay) {
    snapCandidates.value = getCompatibleProxyAnchors(props.whiteboxOverlay, initialSeg.position)
    snappedNodeId.value = initialSeg.proxyNodeId ?? null
  }
  capture(event)
}

function startJunctionDrag(event: PointerEvent, leftIndex: number) {
  if (props.tool !== 'edit' || event.button !== 0) return
  event.stopPropagation()
  drag = { kind: 'junction', pointerId: event.pointerId, leftIndex }
  isDraggingHandle.value = true
  capture(event)
}

function selectSegment(event: PointerEvent, index: number) {
  if (props.tool !== 'edit') return
  event.stopPropagation()
  emit('selectSegment', index)
}

function onSegmentDoubleClick(event: MouseEvent, index: number) {
  if (props.tool !== 'edit' || !props.canonical?.[index]) return
  event.stopPropagation()
  const box = frameEl.value?.getBoundingClientRect()
  if (!box || box.width === 0) return
  const clickPt = clampPoint({
    x: (event.clientX - box.left) / box.width,
    y: (event.clientY - box.top) / box.height,
  })
  const split = splitCanonicalSegment(props.canonical[index], clickPt, `seg-${Date.now()}`)
  if (!split) return
  const next = [...props.canonical]
  next.splice(index, 1, split[0], split[1])
  emit('updateCanonical', next)
  emit('selectSegment', index + 1)
}

function onSegmentContextDelete(event: MouseEvent, index: number) {
  if (props.tool !== 'edit') return
  event.stopPropagation()
  emit('deleteSegment', index)
}

function startExtendDrag(event: PointerEvent) {
  if (props.tool !== 'edit' || event.button !== 0 || !props.canonical?.length) return
  event.stopPropagation()
  const lastEnd = segmentEndpoints(props.canonical[props.canonical.length - 1]).end
  extending.value = [lastEnd]
  drag = { kind: 'extend', pointerId: event.pointerId }
  liveHud.value = { x: lastEnd.x, y: lastEnd.y, text: 'Drag to add segment' }
  capture(event)
}

function onPointerDown(event: PointerEvent) {
  if (!props.imageUrl || event.button !== 0) return
  const target = event.target as HTMLElement | null
  if (target?.closest('.canvas-micro-btn, .enter-3d-card')) return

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
        text: orb.position === 'Orbit' ? `Slide helix · ${orb.turns.toFixed(2)}×` : 'Junction',
      }
      const syncedLeft = syncAdjacentJunctions(next, i)
      emit('updateCanonical', syncAdjacentJunctions(syncedLeft, i + 1))
      return
    }
    if (next[i].position === 'Orbit') {
      next[i] = moveSegmentEndpoint(next[i], 'end', pt)
      const exactExit = segmentEndpoints(next[i]).end
      next[i + 1] = moveSegmentEndpoint(next[i + 1], 'start', exactExit)
      liveHud.value = { x: exactExit.x, y: exactExit.y, text: 'Slide orbit exit' }
      const syncedLeft = syncAdjacentJunctions(next, i)
      emit('updateCanonical', syncAdjacentJunctions(syncedLeft, i + 1))
      return
    }
    next[i] = moveSegmentEndpoint(next[i], 'end', pt)
    next[i + 1] = moveSegmentEndpoint(next[i + 1], 'start', pt)
    const syncedLeft = syncAdjacentJunctions(next, i)
    liveHud.value = { x: pt.x, y: pt.y, text: 'Junction' }
    emit('updateCanonical', syncAdjacentJunctions(syncedLeft, i + 1))
    return
  }

  const seg = next[active.segIndex]
  const init = active.initialSeg
  if (!seg) return

  switch (seg.position) {
    case 'Transition': {
      if (active.handle === 'start') next[active.segIndex] = { ...seg, start: pt }
      else if (active.handle === 'end') next[active.segIndex] = { ...seg, end: pt }
      liveHud.value = { x: pt.x, y: pt.y, text: active.handle === 'start' ? 'Transition Start' : 'Transition End' }
      break
    }
    case 'Orbit':
    case 'Spiral': {
      const initOrbit = init.position === 'Orbit' || init.position === 'Spiral' ? init : seg
      if (active.handle === 'center') {
        if (props.whiteboxOverlay && snapCandidates.value.length > 0) {
          // Magnetic Proxy Snapping: always anchor Orbit/Spiral center to a valid 3D scene proxy (never float in empty space)
          const snapped = snapPointToCompatibleProxy(props.whiteboxOverlay, seg.position, pt)
          if (snapped) {
            snappedNodeId.value = snapped.node_id
            next[active.segIndex] = {
              ...seg,
              center: snapped.center,
              targetAnchor: snapped.center,
              proxyNodeId: snapped.node_id,
              targetSubject: snapped.label,
            }
            liveHud.value = { x: snapped.center.x, y: snapped.center.y, text: `吸附 → ${snapped.label} (${snapped.node_id})` }
          }
        } else {
          next[active.segIndex] = { ...seg, center: pt, targetAnchor: pt }
          liveHud.value = { x: pt.x, y: pt.y, text: 'Orbit center' }
        }
      } else if (active.handle === 'radius') {
        if (event.shiftKey) {
          // Shift + drag right handle vertically -> adjust perspective flatness (ry)
          const dy = active.startNorm.y - pt.y
          const ry = Math.max(0.01, Math.min(0.24, initOrbit.ry + dy * 0.7))
          next[active.segIndex] = { ...seg, ry }
          liveHud.value = { x: pt.x, y: pt.y, text: `Flatness ${(ry / Math.max(0.01, seg.rx)).toFixed(2)} (Shift)` }
        } else {
          // Plain horizontal drag -> adjust radius (rx) cleanly keeping aspect ratio
          const rx = Math.max(0.024, Math.min(0.42, Math.abs(pt.x - seg.center.x)))
          const ratio = initOrbit.ry / Math.max(0.01, initOrbit.rx)
          const ry = Math.max(0.01, Math.min(0.24, rx * ratio))
          next[active.segIndex] = { ...seg, rx, ry }
          liveHud.value = { x: pt.x, y: pt.y, text: `Radius ${(rx * 100).toFixed(1)}%` }
        }
      } else if (active.handle === 'turns') {
        if (event.altKey) {
          // Alt + vertical drag -> lock height (rise), adjust coil density / turns in place!
          const dy = active.startNorm.y - pt.y
          const rawTurns = initOrbit.turns + dy * 14
          const turns = Math.max(0.5, Math.min(5.0, Math.round(rawTurns * 20) / 20))
          next[active.segIndex] = { ...seg, turns }
          liveHud.value = { x: pt.x, y: pt.y, text: `Turns ${turns.toFixed(2)}× (Alt)` }
        } else {
          // Plain vertical drag -> stretch/compress spiral height (rise), keeping turns intact like a spring
          const span = Math.max(0, Math.min(0.36, seg.center.y - seg.ry - pt.y))
          next[active.segIndex] = { ...seg, rise: span }
          liveHud.value = { x: pt.x, y: pt.y, text: `Height ${(span * 100).toFixed(0)}% · ${seg.turns.toFixed(2)}×` }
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
      } else if ((active.handle === 'obs0' || active.handle === 'obs1') && initWeave.obstacles && seg.obstacles) {
        const obsIdx = active.handle === 'obs0' ? 0 : 1
        const dx = pt.x - active.startNorm.x
        const dy = pt.y - active.startNorm.y
        const nextObstacles: [typeof seg.obstacles[0], typeof seg.obstacles[1]] = [
          { ...initWeave.obstacles[0], base: { ...initWeave.obstacles[0].base } },
          { ...initWeave.obstacles[1], base: { ...initWeave.obstacles[1].base } },
        ]
        nextObstacles[obsIdx].base = clampPoint({
          x: initWeave.obstacles[obsIdx].base.x + dx,
          y: initWeave.obstacles[obsIdx].base.y + dy,
        })
        const nextPeaks: [Point2D, Point2D] = [{ ...initWeave.peaks[0] }, { ...initWeave.peaks[1] }]
        nextPeaks[obsIdx] = clampPoint({
          x: initWeave.peaks[obsIdx].x + dx,
          y: initWeave.peaks[obsIdx].y + dy,
        })
        next[active.segIndex] = { ...seg, obstacles: nextObstacles, peaks: nextPeaks }
        liveHud.value = { x: pt.x, y: pt.y, text: `Pillar Proxy ${obsIdx + 1}` }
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
          liveHud.value = { x: pt.x, y: pt.y, text: 'Symmetric weave (Alt)' }
        } else {
          next[active.segIndex] =
            active.handle === 'peak0'
              ? { ...seg, peaks: [pt, seg.peaks[1]] }
              : { ...seg, peaks: [seg.peaks[0], pt] }
          liveHud.value = { x: pt.x, y: pt.y, text: 'Weave peak' }
        }
      }
      break
    }
    case 'Follow': {
      if (seg.guideRail && seg.guideRail.length >= 2) {
        const rail = sampleFollowRail(seg)
        const [t0, t1] = seg.railRange ?? [0, 1]
        const proj = projectPointToRailT(rail, pt)
        if (active.handle === 'railStart') {
          const nextT0 = Math.min(proj.t, t1 - 0.05)
          next[active.segIndex] = { ...seg, railRange: [nextT0, t1] }
          liveHud.value = { x: pt.x, y: pt.y, text: `Rail ${Math.round(nextT0 * 100)}% → ${Math.round(t1 * 100)}%` }
        } else if (active.handle === 'railEnd') {
          const nextT1 = Math.max(proj.t, t0 + 0.05)
          next[active.segIndex] = { ...seg, railRange: [t0, nextT1] }
          liveHud.value = { x: pt.x, y: pt.y, text: `Rail ${Math.round(t0 * 100)}% → ${Math.round(nextT1 * 100)}%` }
        } else if (active.handle === 'railOffset') {
          if (event.altKey) {
            const clampedOffset = Math.max(-0.08, Math.min(0.08, proj.signedOffset))
            next[active.segIndex] = { ...seg, railOffset: clampedOffset }
            liveHud.value = {
              x: pt.x,
              y: pt.y,
              text: `Offset ${clampedOffset >= 0 ? '+' : ''}${(clampedOffset * 100).toFixed(1)}% (Alt)`,
            }
          } else {
            // Plain drag on midpoint slides the entire active window [t0, t1] along the rail!
            const initFollow = init.position === 'Follow' ? init : seg
            const [it0, it1] = initFollow.railRange ?? [0, 1]
            const startProj = projectPointToRailT(rail, active.startNorm)
            const dt = proj.t - startProj.t
            const span = it1 - it0
            const nextT0 = Math.max(0, Math.min(1 - span, it0 + dt))
            const nextT1 = nextT0 + span
            next[active.segIndex] = { ...seg, railRange: [nextT0, nextT1] }
            liveHud.value = { x: pt.x, y: pt.y, text: `Slide ${Math.round(nextT0 * 100)}% → ${Math.round(nextT1 * 100)}%` }
          }
        }
      } else if (active.handle === 'anchor' && typeof active.anchorIndex === 'number') {
        const anchors = seg.anchors.map((a, idx) => (idx === active.anchorIndex ? pt : a))
        next[active.segIndex] = { ...seg, anchors }
        liveHud.value = { x: pt.x, y: pt.y, text: `Waypoint ${active.anchorIndex + 1}` }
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
  if (active.kind === 'extend') {
    const norm = eventToNorm(event)
    if (!norm) return
    const pt = clampPoint(norm)
    const pts = extending.value ?? []
    if (pts.length === 0 || dist(pts[pts.length - 1], pt) >= 0.004) {
      const nextPts = [...pts, pt]
      extending.value = nextPts
      const preview = inferAppendSegment(nextPts, 'preview')
      liveHud.value = { x: pt.x, y: pt.y, text: `+ ${POSITION_META[preview.position].label}` }
    }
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
  if (drag.kind === 'handle' || drag.kind === 'junction') {
    const edited = drag.kind === 'handle' ? [drag.segIndex] : [drag.leftIndex, drag.leftIndex + 1]
    liveHud.value = null
    isDraggingHandle.value = false
    snapCandidates.value = []
    snappedNodeId.value = null
    emit('commitEdit', edited)
  }
  if (drag.kind === 'extend') {
    const pts = extending.value ?? []
    extending.value = null
    liveHud.value = null
    if (props.canonical?.length && pts.length >= 1) {
      const added = inferAppendSegment(pts, `seg-${Date.now()}`)
      const next = [...props.canonical, added]
      emit('updateCanonical', next)
      emit('selectSegment', next.length - 1)
      emit('commitEdit', [next.length - 1])
    }
  }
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

function orbitTopHandleY(seg: CanonicalRadial): number {
  return clamp01(seg.center.y - seg.rise - seg.ry) * natH.value
}

function orbitConeGeom(seg: CanonicalRadial) {
  const cx = seg.center.x * natW.value
  const cy = seg.center.y * natH.value
  const rx = Math.max(strokeWidth.value * 2.2, seg.rx * natW.value * 0.54)
  const ry = Math.max(strokeWidth.value * 1.1, seg.ry * natH.value * 0.62)
  const apexY = clamp01(seg.center.y - Math.max(seg.rise + seg.ry * 1.1, seg.rx * 0.7)) * natH.value
  const bodyPath = `M ${cx - rx} ${cy} L ${cx} ${apexY} L ${cx + rx} ${cy} A ${rx} ${ry} 0 0 1 ${cx - rx} ${cy} Z`
  return { cx, cy, rx, ry, apexY, bodyPath }
}

function weaveCylinderGeom(obs: { base: Point2D; rx: number; height: number }) {
  const cx = obs.base.x * natW.value
  const cy = obs.base.y * natH.value
  const rx = Math.max(strokeWidth.value * 1.05, obs.rx * natW.value)
  const ry = Math.max(strokeWidth.value * 0.55, rx * 0.42)
  const topY = clamp01(obs.base.y - obs.height) * natH.value
  const bodyPath = `M ${cx - rx} ${topY} L ${cx - rx} ${cy} A ${rx} ${ry} 0 0 0 ${cx + rx} ${cy} L ${cx + rx} ${topY} A ${rx} ${ry} 0 0 1 ${cx - rx} ${topY} Z`
  return { cx, cy, rx, ry, topY, bodyPath }
}

function proxyTagPos(seg: CanonicalSegment): Point2D | null {
  if (!seg.targetSubject) return null
  if (seg.position === 'Orbit' || seg.position === 'Spiral') {
    const apexYNorm = clamp01(seg.center.y - Math.max(seg.rise + seg.ry * 1.1, seg.rx * 0.7))
    return clampPoint({ x: seg.center.x, y: apexYNorm - 0.022 })
  }
  if (seg.position === 'Follow' && seg.guideRail?.length) {
    const activePts = sampleFollowActiveRail(seg)
    const mid = activePts[Math.floor(activePts.length / 2)] ?? canonicalMid(seg)
    return clampPoint({ x: mid.x, y: mid.y - 0.024 })
  }
  if (seg.position === 'Weave' && seg.obstacles?.length) {
    const midX = (seg.obstacles[0].base.x + seg.obstacles[1].base.x) / 2
    const topY = Math.min(seg.obstacles[0].base.y - seg.obstacles[0].height, seg.obstacles[1].base.y - seg.obstacles[1].height)
    return clampPoint({ x: midX, y: topY - 0.018 })
  }
  return null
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
  const out: { key: string; gradId: string; points: Point2D[]; fromColor: string; toColor: string }[] = []
  for (let i = 0; i < props.canonical.length - 1; i++) {
    const bridge = segmentTransitionBridge(props.canonical[i], props.canonical[i + 1])
    if (bridge) {
      out.push({
        key: `bridge-${i}`,
        gradId: `bridge-grad-${i}`,
        points: bridge,
        fromColor: POSITION_META[props.canonical[i].position].color,
        toColor: POSITION_META[props.canonical[i + 1].position].color,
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

const selectedDeletePos = computed(() => {
  if (!isEditing.value || props.selectedIndex === null || !props.canonical?.[props.selectedIndex]) return null
  const seg = props.canonical[props.selectedIndex]
  const mid = canonicalMid(seg)
  return clampPoint({ x: mid.x + 0.025, y: mid.y - 0.025 })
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
          <defs v-if="transitionBridges.length">
            <linearGradient
              v-for="bridge in transitionBridges"
              :id="bridge.gradId"
              :key="`def-${bridge.key}`"
              gradientUnits="userSpaceOnUse"
              :x1="bridge.points[0].x * natW"
              :y1="bridge.points[0].y * natH"
              :x2="bridge.points[bridge.points.length - 1].x * natW"
              :y2="bridge.points[bridge.points.length - 1].y * natH"
            >
              <stop offset="0%" :stop-color="bridge.fromColor" />
              <stop offset="100%" :stop-color="bridge.toColor" />
            </linearGradient>
          </defs>
          <g class="stroke-color on">
            <!-- Smooth solid G1 gradient bridges connecting constrained proxies seamlessly -->
            <template v-for="bridge in transitionBridges" :key="bridge.key">
              <path
                :d="toPath(bridge.points)"
                fill="none"
                stroke="rgba(255,255,255,0.84)"
                :stroke-width="strokeWidth * 1.9"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
              <path
                :d="toPath(bridge.points)"
                fill="none"
                :stroke="`url(#${bridge.gradId})`"
                :stroke-width="strokeWidth * 1.05"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </template>
            <template v-for="(seg, index) in canonical" :key="seg.id">
              <!-- Orbit: back dashed / front solid 3D perspective ellipse/spiral + explicit 2.5D Cone Proxy -->
              <g v-if="seg.position === 'Orbit' || seg.position === 'Spiral'" class="canonical-seg" :class="{ selected: selectedIndex === index }">
                <!-- Explicit 2.5D High-Visibility Bright Yellow Cone Proxy anchored on the target subject -->
                <g
                  v-if="showProxies"
                  class="orbit-proxy"
                  :class="{ interactive: isEditing }"
                  :opacity="isEditing && selectedIndex === index ? 1 : 0.92"
                  @pointerdown="isEditing && startHandleDrag($event, index, 'center')"
                >
                  <!-- Translucent bright yellow cone volume -->
                  <path
                    :d="orbitConeGeom(seg).bodyPath"
                    :fill="isEditing && selectedIndex === index ? 'rgba(250, 204, 21, 0.36)' : 'rgba(250, 204, 21, 0.26)'"
                    stroke="#EAB308"
                    :stroke-width="strokeWidth * 0.72"
                    stroke-linejoin="round"
                  />
                  <!-- Base footprint ellipse -->
                  <ellipse
                    :cx="orbitConeGeom(seg).cx"
                    :cy="orbitConeGeom(seg).cy"
                    :rx="orbitConeGeom(seg).rx"
                    :ry="orbitConeGeom(seg).ry"
                    fill="rgba(253, 224, 71, 0.28)"
                    stroke="#FACC15"
                    :stroke-width="strokeWidth * 0.78"
                    :stroke-dasharray="`${strokeWidth * 1.3} ${strokeWidth * 0.9}`"
                  />
                  <!-- Center vertical axis line to apex -->
                  <line
                    :x1="orbitConeGeom(seg).cx"
                    :y1="orbitConeGeom(seg).cy"
                    :x2="orbitConeGeom(seg).cx"
                    :y2="orbitConeGeom(seg).apexY"
                    stroke="#FDE047"
                    :stroke-width="strokeWidth * 0.58"
                    :stroke-dasharray="`${strokeWidth * 1.2} ${strokeWidth * 0.8}`"
                  />
                  <!-- Apex & base center dots -->
                  <circle
                    :cx="orbitConeGeom(seg).cx"
                    :cy="orbitConeGeom(seg).apexY"
                    :r="strokeWidth * 0.9"
                    fill="#FACC15"
                    stroke="#854D0E"
                    :stroke-width="strokeWidth * 0.32"
                  />
                  <circle
                    :cx="orbitConeGeom(seg).cx"
                    :cy="orbitConeGeom(seg).cy"
                    :r="strokeWidth * 1.0"
                    fill="#FACC15"
                    stroke="#854D0E"
                    :stroke-width="strokeWidth * 0.35"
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
                    :stroke="POSITION_META[seg.position].color"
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
                    :stroke="POSITION_META[seg.position].color"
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
                  @dblclick="onSegmentDoubleClick($event, index)"
                  @contextmenu.prevent="onSegmentContextDelete($event, index)"
                />
              </g>

              <!-- Transition: clean regularized dashed bridge -->
              <g
                v-else-if="seg.position === 'Transition'"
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
                  :stroke="POSITION_META.Transition.color"
                  :stroke-width="strokeWidth * 1.05"
                  :stroke-dasharray="`${strokeWidth * 2.2} ${strokeWidth * 1.5}`"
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
                  @dblclick="onSegmentDoubleClick($event, index)"
                  @contextmenu.prevent="onSegmentContextDelete($event, index)"
                />
              </g>

              <!-- Weave & Follow: smooth spline with halo casing + flow chevrons -->
              <g v-else class="canonical-seg" :class="{ selected: selectedIndex === index }">
                <!-- Weave Obstacle Proxy: high-visibility bright yellow slender cylinders fitted to tree trunks -->
                <template v-if="showProxies && seg.position === 'Weave' && seg.obstacles?.length">
                  <g
                    v-for="(obs, obsIdx) in seg.obstacles"
                    :key="`obs-${obsIdx}`"
                    class="weave-proxy"
                    :class="{ interactive: isEditing }"
                    :opacity="isEditing && selectedIndex === index ? 1 : 0.92"
                    @pointerdown="isEditing && startHandleDrag($event, index, obsIdx === 0 ? 'obs0' : 'obs1')"
                  >
                    <path
                      :d="weaveCylinderGeom(obs).bodyPath"
                      :fill="isEditing && selectedIndex === index ? 'rgba(250, 204, 21, 0.44)' : 'rgba(250, 204, 21, 0.32)'"
                      stroke="#EAB308"
                      :stroke-width="strokeWidth * 0.68"
                    />
                    <ellipse
                      :cx="weaveCylinderGeom(obs).cx"
                      :cy="weaveCylinderGeom(obs).topY"
                      :rx="weaveCylinderGeom(obs).rx"
                      :ry="weaveCylinderGeom(obs).ry"
                      fill="rgba(253, 224, 71, 0.45)"
                      stroke="#FACC15"
                      :stroke-width="strokeWidth * 0.68"
                    />
                    <ellipse
                      :cx="weaveCylinderGeom(obs).cx"
                      :cy="weaveCylinderGeom(obs).cy"
                      :rx="weaveCylinderGeom(obs).rx"
                      :ry="weaveCylinderGeom(obs).ry"
                      fill="none"
                      stroke="#EAB308"
                      :stroke-width="strokeWidth * 0.65"
                      :stroke-dasharray="`${strokeWidth * 1.1} ${strokeWidth * 0.8}`"
                    />
                  </g>
                </template>
                <!-- Scene Object Proxy: high-visibility bright yellow highlight hugging the curb / road element -->
                <g v-if="showProxies && seg.position === 'Follow' && seg.guideRail?.length" class="follow-rail-proxy">
                  <!-- Full underlying object edge (translucent yellow rail guide) -->
                  <path
                    :d="toPath(sampleFollowRail(seg))"
                    fill="none"
                    :stroke="isEditing && selectedIndex === index ? 'rgba(250, 204, 21, 0.36)' : 'rgba(250, 204, 21, 0.24)'"
                    :stroke-width="strokeWidth * 2.4"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                  <!-- Active followed span strictly ON the curb/road object (bright yellow band + crisp edge) -->
                  <path
                    :d="toPath(sampleFollowActiveRail(seg))"
                    fill="none"
                    :stroke="isEditing && selectedIndex === index ? 'rgba(250, 204, 21, 0.56)' : 'rgba(250, 204, 21, 0.42)'"
                    :stroke-width="strokeWidth * 3.3"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                  <path
                    :d="toPath(sampleFollowActiveRail(seg))"
                    fill="none"
                    stroke="#EAB308"
                    :stroke-width="strokeWidth * 0.9"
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
                      stroke="#EAB308"
                      :stroke-width="strokeWidth * 0.45"
                      :stroke-dasharray="`${strokeWidth} ${strokeWidth}`"
                    />
                    <line
                      :x1="sampleFollowActiveRail(seg)[sampleFollowActiveRail(seg).length - 1].x * natW"
                      :y1="sampleFollowActiveRail(seg)[sampleFollowActiveRail(seg).length - 1].y * natH"
                      :x2="segmentEndpoints(seg).end.x * natW"
                      :y2="segmentEndpoints(seg).end.y * natH"
                      stroke="#EAB308"
                      :stroke-width="strokeWidth * 0.45"
                      :stroke-dasharray="`${strokeWidth} ${strokeWidth}`"
                    />
                  </template>
                </g>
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
                  @dblclick="onSegmentDoubleClick($event, index)"
                  @contextmenu.prevent="onSegmentContextDelete($event, index)"
                />
              </g>

              <!-- Direct Manipulation Handles (shown only in Edit mode for selected segment) -->
              <g v-if="isEditing && selectedIndex === index" class="seg-handles">
                <template v-if="seg.position === 'Transition'">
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
                <template v-else-if="seg.position === 'Orbit' || seg.position === 'Spiral'">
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
                <template v-else-if="seg.position === 'Follow'">
                  <template v-if="seg.guideRail?.length">
                    <!-- Object-Proxy Start / End sliders right ON the highlighted bright yellow curb/road proxy -->
                    <circle
                      class="svg-handle"
                      :cx="sampleFollowActiveRail(seg)[0].x * natW"
                      :cy="sampleFollowActiveRail(seg)[0].y * natH"
                      :r="strokeWidth * 1.6"
                      fill="#FEF08A"
                      stroke="#A16207"
                      :stroke-width="strokeWidth * 0.6"
                      @pointerdown="startHandleDrag($event, index, 'railStart')"
                    />
                    <circle
                      class="svg-handle"
                      :cx="canonicalMid(seg).x * natW"
                      :cy="canonicalMid(seg).y * natH"
                      :r="strokeWidth * 1.25"
                      :fill="POSITION_META.Follow.color"
                      stroke="#fff"
                      :stroke-width="strokeWidth * 0.5"
                      @pointerdown="startHandleDrag($event, index, 'railOffset')"
                    />
                    <circle
                      class="svg-handle"
                      :cx="sampleFollowActiveRail(seg)[sampleFollowActiveRail(seg).length - 1].x * natW"
                      :cy="sampleFollowActiveRail(seg)[sampleFollowActiveRail(seg).length - 1].y * natH"
                      :r="strokeWidth * 1.6"
                      fill="#FEF08A"
                      stroke="#A16207"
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
                      :stroke="POSITION_META.Follow.color"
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

        <!-- Live Drag-to-Extend preview stroke from E -->
        <path
          v-if="extending && extending.length >= 2"
          :d="toPath(extending)"
          fill="none"
          stroke="#3B6E8C"
          :stroke-width="strokeWidth * 0.95"
          :stroke-dasharray="`${strokeWidth * 2} ${strokeWidth * 1.4}`"
          stroke-linecap="round"
          stroke-linejoin="round"
        />

        <!-- 3D optimization results are displayed inside 3D View; 2D canvas stays 100% faithful to user's editable canonical curves & yellow proxies -->

        <!-- Magnetic Proxy Snap Candidates (shown while dragging Orbit/Spiral center to re-bind target) -->
        <g v-if="snapCandidates.length" style="pointer-events: none">
          <g v-for="cand in snapCandidates" :key="`snap-${cand.node_id}`">
            <circle
              :cx="cand.center.x * natW"
              :cy="cand.center.y * natH"
              :r="snappedNodeId === cand.node_id ? strokeWidth * 3.0 : strokeWidth * 2.0"
              :fill="snappedNodeId === cand.node_id ? 'rgba(250, 204, 21, 0.35)' : 'rgba(15, 23, 42, 0.16)'"
              :stroke="snappedNodeId === cand.node_id ? '#EAB308' : '#FFFFFF'"
              :stroke-width="strokeWidth * 0.55"
            />
            <circle
              :cx="cand.center.x * natW"
              :cy="cand.center.y * natH"
              :r="strokeWidth * 0.8"
              :fill="snappedNodeId === cand.node_id ? '#EAB308' : '#0F172A'"
              stroke="#FFFFFF"
              :stroke-width="strokeWidth * 0.3"
            />
          </g>
        </g>

        <!-- Raw red stroke (dims away once canonicalized or whitebox-optimized) -->
        <path
          v-if="visible"
          class="stroke-red"
          :class="{ dim: hasCanonical || !!whiteboxOverlay, breathe: loading && !hasCanonical && !whiteboxOverlay }"
          :d="toPath(visible)"
          fill="none"
          stroke="#E23B3B"
          :stroke-width="strokeWidth"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>

      <!-- Minimal Blueprint Proxy Callout Tags (shown when Proxies toggle is on) -->
      <template v-if="hasCanonical && showProxies && canonical">
        <template v-for="(seg, index) in canonical" :key="`ptag-${seg.id}`">
          <div
            v-if="proxyTagPos(seg)"
            class="proxy-tag"
            :class="{ active: isEditing && selectedIndex === index }"
            :style="{
              left: `${proxyTagPos(seg)!.x * 100}%`,
              top: `${proxyTagPos(seg)!.y * 100}%`,
              '--proxy-color': POSITION_META[seg.position].color,
            }"
          >
            <span class="proxy-tag-dot" />
            <span>{{ seg.targetSubject }}</span>
          </div>
        </template>
      </template>

      <!-- Minimal Start / End endpoint badges + Edit-mode on-canvas + / × micro-actions -->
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
        <button
          v-if="isEditing"
          type="button"
          class="canvas-micro-btn extend-btn"
          title="Drag or click to add next segment"
          :style="{ left: `${startEndMarkers.end.x * 100}%`, top: `${startEndMarkers.end.y * 100}%` }"
          @pointerdown="startExtendDrag"
        >
          <Plus :size="11" :stroke-width="2.4" />
        </button>
        <button
          v-if="isEditing && selectedDeletePos && selectedIndex !== null"
          type="button"
          class="canvas-micro-btn delete-btn"
          title="Delete selected segment (Backspace)"
          :style="{ left: `${selectedDeletePos.x * 100}%`, top: `${selectedDeletePos.y * 100}%` }"
          @pointerdown.stop
          @click.stop="emit('deleteSegment', selectedIndex)"
        >
          <X :size="10" :stroke-width="2.4" />
        </button>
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

    <!-- Bottom-right 3D View Entry Card (appears when White-Box 3D optimization result is ready) -->
    <button
      v-if="whiteboxOverlay"
      type="button"
      class="enter-3d-card"
      title="进入全幅 Three.js 3D 视图检查白模与轨迹"
      @pointerdown.stop
      @click.stop="emit('open3d')"
    >
      <div class="enter-3d-head">
        <Box :size="15" :stroke-width="2" />
        <span>进入 3D 视图</span>
      </div>
      <div class="enter-3d-meta">
        <span>{{ whiteboxOverlay.segmenter === 'vlm' ? (whiteboxOverlay.vlm_model || 'VLM') : whiteboxOverlay.segmenter === 'client_edit' ? '已微调' : 'Fallback' }}</span>
        <span>·</span>
        <span>{{ whiteboxOverlay.segments.length }} 段</span>
        <span>·</span>
        <span>minSDF {{ whiteboxOverlay.min_clearance_m.toFixed(2) }}m</span>
      </div>
    </button>
  </div>
</template>
