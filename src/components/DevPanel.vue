<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Check, ChevronDown, Copy, PanelRight, RotateCw, Trash2 } from 'lucide-vue-next'
import { POSITION_META, POSITION_ORDER, syncAdjacentJunctions } from '../domain/canonical'
import { LOCAL_MODEL_ID, type InferExchange } from '../domain/infer'
import type { CanonicalSegment, PositionType } from '../domain/types'

export type RightPanelTab = 'properties' | 'inspect'

const props = defineProps<{
  collapsed: boolean
  activeTab: RightPanelTab
  imageUrl: string | null
  exchange: InferExchange | null
  canonical: CanonicalSegment[] | null
  selectedIndex: number | null
}>()

const emit = defineEmits<{
  toggle: []
  tab: [tab: RightPanelTab]
  selectSegment: [index: number]
  deleteSegment: [index: number]
  changePosition: [payload: { index: number; position: PositionType }]
  updateCanonical: [segments: CanonicalSegment[]]
}>()

const compositeUrl = ref<string | null>(null)
const segmentMapUrl = ref<string | null>(null)
const panelWidth = ref(380)
const openPrompt = ref(false)
const openThinking = ref(false)
const openResponse = ref(true)
const preview = ref<{ src: string; title: string } | null>(null)
const copiedKey = ref<'prompt' | 'response' | null>(null)
let copyTimer: number | null = null

function replaceUrl(current: string | null, blob: Blob | undefined) {
  if (current) URL.revokeObjectURL(current)
  return blob ? URL.createObjectURL(blob) : null
}

watch(
  () => props.exchange,
  (exchange) => {
    compositeUrl.value = replaceUrl(compositeUrl.value, exchange?.composite)
    segmentMapUrl.value = replaceUrl(segmentMapUrl.value, exchange?.segmentMap ?? undefined)
    copiedKey.value = null
    if (exchange) openResponse.value = true
  },
  { immediate: true },
)

const selectedSegment = computed(() =>
  props.canonical && props.selectedIndex !== null ? props.canonical[props.selectedIndex] ?? null : null,
)

function updateSelected(patcher: (seg: CanonicalSegment) => CanonicalSegment) {
  if (!props.canonical || props.selectedIndex === null) return
  const current = props.canonical[props.selectedIndex]
  if (!current) return
  const next = [...props.canonical]
  next[props.selectedIndex] = patcher(current)
  emit('updateCanonical', syncAdjacentJunctions(next, props.selectedIndex))
}

function setOrbitField(field: 'turns' | 'rise' | 'rx' | 'flatness' | 'clockwise', value: number | boolean) {
  updateSelected((seg) => {
    if (seg.position !== 'Orbit' && seg.position !== 'Spiral') return seg
    if (field === 'turns' && typeof value === 'number') return { ...seg, turns: value }
    if (field === 'rise' && typeof value === 'number') return { ...seg, rise: value }
    if (field === 'rx' && typeof value === 'number') {
      const ratio = seg.ry / Math.max(0.01, seg.rx)
      return { ...seg, rx: value, ry: Math.max(0.01, Math.min(0.24, value * ratio)) }
    }
    if (field === 'flatness' && typeof value === 'number') {
      return { ...seg, ry: Math.max(0.01, Math.min(0.24, seg.rx * value)) }
    }
    if (field === 'clockwise' && typeof value === 'boolean') return { ...seg, clockwise: value }
    return seg
  })
}

function setFollowField(field: 'start' | 'end' | 'offset', value: number) {
  updateSelected((seg) => {
    if (seg.position !== 'Follow') return seg
    const [t0, t1] = seg.railRange ?? [0, 1]
    if (field === 'start') return { ...seg, railRange: [Math.min(value, t1 - 0.05), t1] }
    if (field === 'end') return { ...seg, railRange: [t0, Math.max(value, t0 + 0.05)] }
    if (field === 'offset') return { ...seg, railOffset: value }
    return seg
  })
}

function startResize(event: PointerEvent) {
  if (props.collapsed) return
  event.preventDefault()
  const startX = event.clientX
  const startW = panelWidth.value
  const onMove = (ev: PointerEvent) => {
    const next = startW + (startX - ev.clientX)
    panelWidth.value = Math.min(720, Math.max(320, next))
  }
  const onUp = () => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
}

onMounted(() => window.addEventListener('keydown', onPreviewKey))
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onPreviewKey)
  if (copyTimer) window.clearTimeout(copyTimer)
  if (compositeUrl.value) URL.revokeObjectURL(compositeUrl.value)
  if (segmentMapUrl.value) URL.revokeObjectURL(segmentMapUrl.value)
})

async function copyText(key: 'prompt' | 'response', text: string) {
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
    copiedKey.value = key
    if (copyTimer) window.clearTimeout(copyTimer)
    copyTimer = window.setTimeout(() => {
      copiedKey.value = null
    }, 1500)
  } catch {
    // clipboard unavailable
  }
}

function openPreview(src: string | null, title: string) {
  if (src) preview.value = { src, title }
}

function onPreviewKey(event: KeyboardEvent) {
  if (event.key === 'Escape') preview.value = null
}

const responseText = computed(() => {
  if (!props.exchange) return ''
  const body = props.exchange.response
  return typeof body === 'string' ? body : JSON.stringify(body, null, 2)
})
</script>

<template>
  <aside
    class="dev-panel"
    :class="{ collapsed }"
    :style="collapsed ? undefined : { width: `${panelWidth}px` }"
  >
    <div v-if="!collapsed" class="dev-resizer" title="Drag to resize" @pointerdown="startResize" />
    <div class="dev-head">
      <div v-if="!collapsed" class="panel-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          class="panel-tab"
          :class="{ active: activeTab === 'properties' }"
          @click="emit('tab', 'properties')"
        >
          Properties
        </button>
        <button
          type="button"
          role="tab"
          class="panel-tab"
          :class="{ active: activeTab === 'inspect' }"
          @click="emit('tab', 'inspect')"
        >
          Inspect
        </button>
      </div>
      <button type="button" class="icon-button" aria-label="Toggle right panel" @click="emit('toggle')">
        <PanelRight :size="16" :stroke-width="1.5" />
      </button>
    </div>

    <!-- TAB 1: PROPERTIES (Trajectory Segments & Proxy Controls) -->
    <div v-if="!collapsed && activeTab === 'properties'" class="dev-body">
      <p v-if="!canonical?.length" class="dev-empty">
        Draw a stroke and click Infer to edit trajectory segments and proxies.
      </p>
      <template v-else>
        <!-- Segment List (replaces obstructing canvas badges) -->
        <section class="prop-section">
          <div class="prop-heading">Segments ({{ canonical.length }})</div>
          <div class="seg-list">
            <div
              v-for="(seg, index) in canonical"
              :key="seg.id"
              class="seg-row"
              :class="{ active: selectedIndex === index }"
              role="button"
              tabindex="0"
              @click="emit('selectSegment', index)"
              @keydown.enter="emit('selectSegment', index)"
            >
              <span class="seg-row-dot" :style="{ background: POSITION_META[seg.position].color }" />
              <span class="seg-row-idx">{{ index + 1 }}</span>
              <span class="seg-row-pos">{{ POSITION_META[seg.position].label }}</span>
              <span v-if="seg.targetSubject" class="seg-row-subj">{{ seg.targetSubject }}</span>
              <span v-if="seg.position === 'Orbit' || seg.position === 'Spiral'" class="seg-row-meta">{{ seg.turns.toFixed(2) }}×</span>
              <span v-else-if="seg.position === 'Follow' && seg.railRange" class="seg-row-meta">
                {{ Math.round((seg.railRange[1] - seg.railRange[0]) * 100) }}%
              </span>
              <button
                type="button"
                class="seg-row-del"
                title="Delete segment"
                @click.stop="emit('deleteSegment', index)"
              >
                <Trash2 :size="12" :stroke-width="1.6" />
              </button>
            </div>
          </div>
        </section>

        <!-- Selected Segment Property Editor -->
        <section v-if="selectedSegment && selectedIndex !== null" class="prop-section prop-card">
          <div class="prop-card-head">
            <span class="seg-row-dot" :style="{ background: POSITION_META[selectedSegment.position].color }" />
            <strong>{{ selectedIndex + 1 }}. {{ POSITION_META[selectedSegment.position].label }}</strong>
            <span v-if="selectedSegment.targetSubject" class="prop-proxy-tag">
              Proxy: {{ selectedSegment.targetSubject }}
            </span>
          </div>

          <!-- Position Type Switcher -->
          <div class="prop-group">
            <div class="prop-label">Motion Type</div>
            <div class="pos-grid">
              <button
                v-for="pos in POSITION_ORDER"
                :key="pos"
                type="button"
                class="pos-btn"
                :class="{ active: selectedSegment.position === pos }"
                :style="selectedSegment.position === pos ? { background: POSITION_META[pos].color, color: '#fff', borderColor: 'transparent' } : undefined"
                @click="emit('changePosition', { index: selectedIndex, position: pos })"
              >
                {{ POSITION_META[pos].label }}
              </button>
            </div>
          </div>

          <!-- Orbit / Spiral Proxy Controls -->
          <div v-if="selectedSegment.position === 'Orbit' || selectedSegment.position === 'Spiral'" class="prop-group">
            <div class="prop-label">{{ selectedSegment.position }} Proxy</div>
            <label class="prop-slider">
              <span class="prop-slider-head">
                <span>Turns</span>
                <span class="prop-val">{{ selectedSegment.turns.toFixed(2) }}×</span>
              </span>
              <input
                type="range"
                min="0.5"
                max="5"
                step="0.05"
                :value="selectedSegment.turns"
                @input="setOrbitField('turns', Number(($event.target as HTMLInputElement).value))"
              />
            </label>
            <label class="prop-slider">
              <span class="prop-slider-head">
                <span>Helix Height</span>
                <span class="prop-val">{{ Math.round(selectedSegment.rise * 100) }}%</span>
              </span>
              <input
                type="range"
                min="0"
                max="0.35"
                step="0.005"
                :value="selectedSegment.rise"
                @input="setOrbitField('rise', Number(($event.target as HTMLInputElement).value))"
              />
            </label>
            <label class="prop-slider">
              <span class="prop-slider-head">
                <span>Radius</span>
                <span class="prop-val">{{ (selectedSegment.rx * 100).toFixed(1) }}%</span>
              </span>
              <input
                type="range"
                min="0.024"
                max="0.32"
                step="0.002"
                :value="selectedSegment.rx"
                @input="setOrbitField('rx', Number(($event.target as HTMLInputElement).value))"
              />
            </label>
            <label class="prop-slider">
              <span class="prop-slider-head">
                <span>Flatness</span>
                <span class="prop-val">{{ (selectedSegment.ry / Math.max(0.01, selectedSegment.rx)).toFixed(2) }}</span>
              </span>
              <input
                type="range"
                min="0.18"
                max="0.95"
                step="0.02"
                :value="selectedSegment.ry / Math.max(0.01, selectedSegment.rx)"
                @input="setOrbitField('flatness', Number(($event.target as HTMLInputElement).value))"
              />
            </label>
            <div class="prop-row-between">
              <span class="prop-sub">Direction</span>
              <button
                type="button"
                class="prop-action-btn"
                @click="setOrbitField('clockwise', !selectedSegment.clockwise)"
              >
                <RotateCw :size="13" :stroke-width="1.6" />
                {{ selectedSegment.clockwise ? 'Clockwise' : 'Counter-CW' }}
              </button>
            </div>
            <p class="prop-shortcut">
              Canvas: Drag top for height · <code>Alt</code>+drag top for turns · Drag right for radius · <code>Shift</code>+drag right for flatness
            </p>
          </div>

          <!-- Follow Rail Proxy Controls -->
          <div v-else-if="selectedSegment.position === 'Follow' && selectedSegment.guideRail?.length" class="prop-group">
            <div class="prop-label">Follow Rail Proxy</div>
            <label class="prop-slider">
              <span class="prop-slider-head">
                <span>Rail Start</span>
                <span class="prop-val">{{ Math.round((selectedSegment.railRange?.[0] ?? 0) * 100) }}%</span>
              </span>
              <input
                type="range"
                min="0"
                max="0.94"
                step="0.01"
                :value="selectedSegment.railRange?.[0] ?? 0"
                @input="setFollowField('start', Number(($event.target as HTMLInputElement).value))"
              />
            </label>
            <label class="prop-slider">
              <span class="prop-slider-head">
                <span>Rail End</span>
                <span class="prop-val">{{ Math.round((selectedSegment.railRange?.[1] ?? 1) * 100) }}%</span>
              </span>
              <input
                type="range"
                min="0.06"
                max="1"
                step="0.01"
                :value="selectedSegment.railRange?.[1] ?? 1"
                @input="setFollowField('end', Number(($event.target as HTMLInputElement).value))"
              />
            </label>
            <label class="prop-slider">
              <span class="prop-slider-head">
                <span>Parallel Offset</span>
                <span class="prop-val">{{ ((selectedSegment.railOffset ?? 0) * 100).toFixed(1) }}%</span>
              </span>
              <input
                type="range"
                min="-0.08"
                max="0.08"
                step="0.002"
                :value="selectedSegment.railOffset ?? 0"
                @input="setFollowField('offset', Number(($event.target as HTMLInputElement).value))"
              />
            </label>
            <p class="prop-shortcut">
              Canvas: Drag proxy ends to trim along rail · Drag mid to slide · <code>Alt</code>+drag mid for parallel offset
            </p>
          </div>

          <!-- Other types brief hint -->
          <div v-else class="prop-group">
            <p class="prop-shortcut">
              Canvas: Drag handles, obstacle pillars, or junctions directly. Hold <code>Alt</code> for free tilt or symmetric amplitude.
            </p>
          </div>
        </section>
      </template>
    </div>

    <!-- TAB 2: INSPECT (VLM Request / Prompt / Response) -->
    <div v-if="!collapsed && activeTab === 'inspect'" class="dev-body">
      <p v-if="!exchange" class="dev-empty">Run Infer to capture this request.</p>
      <template v-else>
        <div class="inspect-meta-bar">
          <span class="dev-mode">
            {{ exchange.mode === 'prototype' ? 'Prototype' : exchange.mode === 'pure' ? 'Pure' : 'Interactive' }} · {{ exchange.model === LOCAL_MODEL_ID ? 'Qwen-8B' : exchange.model }}
          </span>
          <span v-if="exchange.segments" class="dev-badge">
            {{ exchange.segments.length }} spans
          </span>
        </div>
        <section class="dev-triple" :class="{ 'dev-dual': !exchange.segmentMap }">
          <figure>
            <figcaption>Image</figcaption>
            <button v-if="imageUrl" type="button" class="dev-zoom" @click="openPreview(imageUrl, 'Image')">
              <img :src="imageUrl" alt="" />
            </button>
          </figure>
          <figure>
            <figcaption>Composite</figcaption>
            <button v-if="compositeUrl" type="button" class="dev-zoom" @click="openPreview(compositeUrl, 'Composite')">
              <img :src="compositeUrl" alt="" />
            </button>
          </figure>
          <figure v-if="exchange.segmentMap">
            <figcaption>Segments</figcaption>
            <button v-if="segmentMapUrl" type="button" class="dev-zoom" @click="openPreview(segmentMapUrl, 'Segments')">
              <img :src="segmentMapUrl" alt="" />
            </button>
          </figure>
        </section>

        <section class="dev-card">
          <div class="dev-accordion-head" role="button" tabindex="0" @click="openResponse = !openResponse" @keydown.enter="openResponse = !openResponse">
            <span class="dev-accordion-label">
              <ChevronDown :size="15" :stroke-width="1.75" class="dev-chevron" :class="{ open: openResponse }" />
              Response
            </span>
            <button
              v-if="responseText"
              type="button"
              class="dev-copy"
              @click.stop="copyText('response', responseText)"
            >
              <Check v-if="copiedKey === 'response'" :size="12" :stroke-width="1.5" />
              <Copy v-else :size="12" :stroke-width="1.5" />
              {{ copiedKey === 'response' ? 'Copied' : 'Copy' }}
            </button>
          </div>
          <div v-show="openResponse" class="dev-accordion-body">
            <pre class="dev-code">{{ responseText }}</pre>
          </div>
        </section>

        <section v-if="exchange.reasoning" class="dev-card">
          <div class="dev-accordion-head" role="button" tabindex="0" @click="openThinking = !openThinking" @keydown.enter="openThinking = !openThinking">
            <span class="dev-accordion-label">
              <ChevronDown :size="15" :stroke-width="1.75" class="dev-chevron" :class="{ open: openThinking }" />
              Thinking
            </span>
          </div>
          <div v-show="openThinking" class="dev-accordion-body">
            <pre class="dev-code">{{ exchange.reasoning }}</pre>
          </div>
        </section>

        <section class="dev-card">
          <div class="dev-accordion-head" role="button" tabindex="0" @click="openPrompt = !openPrompt" @keydown.enter="openPrompt = !openPrompt">
            <span class="dev-accordion-label">
              <ChevronDown :size="15" :stroke-width="1.75" class="dev-chevron" :class="{ open: openPrompt }" />
              Prompt
            </span>
            <button
              type="button"
              class="dev-copy"
              @click.stop="copyText('prompt', exchange.prompt)"
            >
              <Check v-if="copiedKey === 'prompt'" :size="12" :stroke-width="1.5" />
              <Copy v-else :size="12" :stroke-width="1.5" />
              {{ copiedKey === 'prompt' ? 'Copied' : 'Copy' }}
            </button>
          </div>
          <div v-show="openPrompt" class="dev-accordion-body">
            <pre class="dev-code">{{ exchange.prompt }}</pre>
          </div>
        </section>
      </template>
    </div>

    <Teleport to="body">
      <button v-if="preview" type="button" class="dev-lightbox" @click="preview = null">
        <img :src="preview.src" :alt="preview.title" @click.stop />
      </button>
    </Teleport>
  </aside>
</template>
