<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import AssetPanel, { type SlideAsset } from './components/AssetPanel.vue'
import CanvasStage from './components/CanvasStage.vue'
import Toolbar from './components/Toolbar.vue'
import TopBar from './components/TopBar.vue'
import { fitBezier } from './domain/bezier'
import { cloneCanonical, deleteCanonicalSegment, syncAdjacentJunctions } from './domain/canonical'
import { compositePng } from './domain/composite'
import DevPanel, { type RightPanelTab } from './components/DevPanel.vue'
import type { InferExchange } from './domain/infer'
import { convertCanonicalPosition } from './domain/regularize'
import { smoothStroke } from './domain/smooth'
import type { CanonicalSegment, Point2D, PositionType, ToolMode, WhiteBoxOverlay } from './domain/types'
import {
  VLM_MODEL_OPTIONS,
  canonicalToSegmentsHint,
  fetchPresetSceneImage,
  getCompatibleProxyAnchors,
  runWhiteBoxOptimize,
  snapPointToCompatibleProxy,
  whiteboxToCanonical,
  type WhiteBoxSceneChoice,
} from './experiment/whitebox3d'
import WhiteBox3DViewer from './experiment/whitebox3d/WhiteBox3DViewer.vue'

interface Slide extends SlideAsset {
  file: Blob
  knots: Point2D[] | null
  whiteboxOverlay?: WhiteBoxOverlay | null
  whiteboxRound?: number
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
const showProxies = ref(true)
const whiteboxSceneId = ref<WhiteBoxSceneChoice>('auto')
const vlmModel = ref<string>(VLM_MODEL_OPTIONS[0]?.id ?? 'qwen4-max')
const stageView = ref<'2d' | '3d'>('2d')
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
  slide.whiteboxOverlay = null
  slide.whiteboxRound = 0
  stageView.value = '2d'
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
  stageView.value = '2d'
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
      whiteboxOverlay: null,
      whiteboxRound: 0,
    }
    slides.value.push(slide)
    activeId.value = slide.id
    if (tool.value === 'edit') tool.value = 'draw'
  }
}

async function onSelectPresetScene(choice: WhiteBoxSceneChoice) {
  whiteboxSceneId.value = choice
  if (choice === 'auto') return
  const existing = slides.value.find((s) => new RegExp(`^${choice}\\.`).test(s.name))
  if (existing) {
    selectSlide(existing.id)
    return
  }
  const file = await fetchPresetSceneImage(choice)
  if (file) {
    addFiles([file])
  } else {
    error.value = `无法加载 Scene ${choice} 原图，请确认统一后端正在运行（./backend/run.sh）`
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
    whiteboxOverlay: source.whiteboxOverlay ?? null,
    whiteboxRound: source.whiteboxRound ?? 0,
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
    stageView.value = '2d'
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

function onDeleteSegment(index: number) {
  const slide = active.value
  if (!slide?.canonical || index < 0 || index >= slide.canonical.length) return
  const next = deleteCanonicalSegment(slide.canonical, index)
  if (next.length === 0) {
    slide.canonical = null
    slide.whiteboxOverlay = null
    stageView.value = '2d'
    selectedIndex.value = null
    if (tool.value === 'edit') tool.value = 'draw'
    return
  }
  slide.canonical = next
  selectedIndex.value = Math.min(index, next.length - 1)
  void reoptimizeFromCanonical(null)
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
  if (tool.value === 'edit' && selectedIndex.value !== null && active.value?.canonical?.length) {
    event.preventDefault()
    onDeleteSegment(selectedIndex.value)
    return
  }
  if (!activeId.value) return
  event.preventDefault()
  removeSlide(activeId.value)
}

function selectSlide(id: string) {
  if (id === activeId.value) return
  pending?.abort()
  loading.value = false
  error.value = null
  stageView.value = '2d'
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
  slide.whiteboxOverlay = null
  slide.whiteboxRound = 0
  error.value = null
}

function onUpdateCanonical(next: CanonicalSegment[]) {
  const slide = active.value
  if (!slide) return
  slide.canonical = next
}

let panelReoptTimer = 0
function onPanelUpdateCanonical(next: CanonicalSegment[]) {
  onUpdateCanonical(next)
  window.clearTimeout(panelReoptTimer)
  const idx = selectedIndex.value
  panelReoptTimer = window.setTimeout(() => {
    void reoptimizeFromCanonical(idx !== null ? [idx] : null)
  }, 280)
}

async function onChangePosition(payload: { index: number; position: PositionType }) {
  const slide = active.value
  if (!slide?.canonical || !slide.canonical[payload.index]) return
  let updated = await convertCanonicalPosition(slide.canonical[payload.index], payload.position, slide.file)
  // Enforce Proxy-Anchored binding: keep compatible proxyNodeId or snap to nearest compatible 3D proxy
  if (slide.whiteboxOverlay && payload.position !== 'Transition') {
    const compat = getCompatibleProxyAnchors(slide.whiteboxOverlay, payload.position)
    const alreadyValid = compat.find((c) => c.node_id === updated.proxyNodeId)
    const anchorPt =
      updated.position === 'Orbit' || updated.position === 'Spiral'
        ? updated.center
        : updated.rawSubStroke[Math.floor(updated.rawSubStroke.length / 2)] ?? { x: 0.5, y: 0.5 }
    const bound = alreadyValid ?? snapPointToCompatibleProxy(slide.whiteboxOverlay, payload.position, anchorPt)
    if (bound) {
      updated = {
        ...updated,
        proxyNodeId: bound.node_id,
        targetSubject: bound.label,
        ...(updated.position === 'Orbit' || updated.position === 'Spiral'
          ? { center: bound.center, targetAnchor: bound.center }
          : {}),
      }
      // If converting to Follow, snap guideRail to the bound ribbon proxy's 2D centerline
      if (updated.position === 'Follow') {
        const wf = slide.whiteboxOverlay.wireframes_2d.find(
          (w) => w.node_id === bound.node_id && w.lines.length > 0,
        )
        if (wf && wf.lines[0].length >= 2) {
          const rail = wf.lines[0].map(([x, y]) => ({ x, y }))
          updated = { ...updated, guideRail: rail, railRange: [0.15, 0.85], railOffset: 0 }
        }
      }
    }
  }
  const next = [...slide.canonical]
  next[payload.index] = updated
  slide.canonical = syncAdjacentJunctions(next, payload.index)
  await reoptimizeFromCanonical([payload.index])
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

function buildExchange(slide: Slide, overlay: WhiteBoxOverlay, roundIndex: number): InferExchange {
  const segTag = overlay.segmenter === 'vlm' && overlay.vlm_model ? `VLM:${overlay.vlm_model}` : (overlay.segmenter ?? 'heuristic')
  return {
    mode: 'whitebox3d',
    model: `${segTag} + TRF (${overlay.depth_mode})`,
    prompt: `Unified Navigator VLM + 3D Optimization (Scene ${overlay.scene_id}, segmenter=${segTag}, round=${roundIndex})`,
    composite: slide.file,
    segmentMap: slide.file,
    segments: [],
    response: JSON.stringify(
      {
        segmenter: overlay.segmenter,
        vlm_model: overlay.vlm_model,
        vlm_elapsed_ms: overlay.vlm_elapsed_ms,
        vlm_error: overlay.vlm_error,
        vlm_segments: overlay.vlm_segments,
        opt_elapsed_ms: overlay.elapsed_ms,
        total_energy: overlay.total_energy,
        min_clearance_m: overlay.min_clearance_m,
        energy_breakdown: overlay.energy_breakdown,
        segments: overlay.segments.map((s) => ({
          index: s.index,
          kind: s.kind,
          proxy: s.proxy_node_id,
          dim: s.dim,
          params: s.params,
        })),
      },
      null,
      2,
    ),
  }
}

async function infer() {
  const slide = active.value
  if (!slide?.stroke || loading.value) return
  const current = ++requestId
  const slideId = slide.id
  const controller = new AbortController()
  pending = controller
  const timeout = window.setTimeout(() => controller.abort(), 120_000)
  loading.value = true
  error.value = null
  try {
    const overlay = await runWhiteBoxOptimize(
      slide.name,
      slide.stroke,
      whiteboxSceneId.value,
      null,
      null,
      1,
      controller.signal,
      null,
      vlmModel.value,
    )
    if (current !== requestId) return
    const target = slides.value.find((item) => item.id === slideId)
    if (target) {
      target.whiteboxOverlay = overlay
      target.whiteboxRound = 1
      target.canonical = whiteboxToCanonical(overlay, target.stroke)
      selectedIndex.value = target.canonical.length ? 0 : null
      setTool('edit')
      exchange.value = buildExchange(target, overlay, 1)
    }
  } catch (caught) {
    if (current !== requestId) return
    error.value = controller.signal.aborted
      ? 'Inference timed out'
      : caught instanceof Error
        ? caught.message
        : 'Backend optimization failed'
  } finally {
    window.clearTimeout(timeout)
    if (current === requestId) loading.value = false
  }
}

async function reoptimizeFromCanonical(editedIndices: number[] | null) {
  const slide = active.value
  if (!slide?.stroke || !slide.canonical?.length) return
  const current = ++requestId
  const slideId = slide.id
  pending?.abort()
  const controller = new AbortController()
  pending = controller
  loading.value = true
  error.value = null
  try {
    const nextRound = Math.max(2, (slide.whiteboxRound ?? 1) + 1)
    const hints = canonicalToSegmentsHint(slide.canonical)
    const prevParams =
      editedIndices && slide.whiteboxOverlay && slide.whiteboxOverlay.segments.length === slide.canonical.length
        ? slide.whiteboxOverlay.params_flat
        : null
    const overlay = await runWhiteBoxOptimize(
      slide.name,
      slide.stroke,
      whiteboxSceneId.value,
      prevParams,
      prevParams ? editedIndices : null,
      nextRound,
      controller.signal,
      hints,
    )
    if (current !== requestId) return
    const target = slides.value.find((item) => item.id === slideId)
    if (target) {
      // Only update the 3D overlay (for 3D View); NEVER overwrite the user's 2D editable canonical handles!
      target.whiteboxOverlay = overlay
      target.whiteboxRound = nextRound
      exchange.value = buildExchange(target, overlay, nextRound)
    }
  } catch (caught) {
    if (current !== requestId) return
    if (!controller.signal.aborted) {
      error.value = caught instanceof Error ? caught.message : 'Incremental 3D re-optimization failed'
    }
  } finally {
    if (current === requestId) loading.value = false
  }
}

function onCommitEdit(editedIndices: number[]) {
  void reoptimizeFromCanonical(editedIndices)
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
    <TopBar
      :zoom="zoom"
      :scene-id="whiteboxSceneId"
      :vlm-model="vlmModel"
      @import="fileEl?.click()"
      @select-scene="onSelectPresetScene"
      @select-model="vlmModel = $event"
    />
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
        <WhiteBox3DViewer
          v-if="stageView === '3d' && active?.whiteboxOverlay"
          :overlay="active.whiteboxOverlay"
          :image-url="active?.url ?? null"
          :stroke="active?.stroke ?? null"
          @back-to-2d="stageView = '2d'"
        />
        <CanvasStage
          v-show="!(stageView === '3d' && active?.whiteboxOverlay)"
          :image-url="active?.url ?? null"
          :stroke="active?.stroke ?? null"
          :spans="active?.spans ?? null"
          :segments="active?.segments ?? null"
          :canonical="active?.canonical ?? null"
          :whitebox-overlay="active?.whiteboxOverlay ?? null"
          :selected-index="selectedIndex"
          :show-proxies="showProxies"
          :loading="loading"
          :error="error"
          :clearing="clearing"
          :tool="tool"
          @request-import="fileEl?.click()"
          @import-file="addFiles([$event])"
          @commit="onCommit"
          @update-canonical="onUpdateCanonical"
          @commit-edit="onCommitEdit"
          @select-segment="onSelectSegment"
          @delete-segment="onDeleteSegment"
          @open3d="stageView = '3d'"
          @zoom="zoom = $event"
        />
        <Toolbar
          v-show="stageView === '2d'"
          :tool="tool"
          :show-proxies="showProxies"
          :can-edit="!!active?.canonical?.length || !!active?.whiteboxOverlay"
          :can-clear="!!active?.stroke"
          :can-infer="!!active?.stroke && !loading && !clearing"
          :can-export="!!active"
          @tool="setTool"
          @show-proxies="showProxies = $event"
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
        @delete-segment="onDeleteSegment"
        @change-position="onChangePosition"
        @update-canonical="onPanelUpdateCanonical"
      />
    </div>
  </div>
</template>
