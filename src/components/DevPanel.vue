<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Check, ChevronDown, Copy, PanelRight } from 'lucide-vue-next'
import { LOCAL_MODEL_ID, type InferExchange } from '../domain/infer'

const props = defineProps<{
  collapsed: boolean
  imageUrl: string | null
  exchange: InferExchange | null
}>()
const emit = defineEmits<{ toggle: [] }>()

const compositeUrl = ref<string | null>(null)
const segmentMapUrl = ref<string | null>(null)
const panelWidth = ref(460)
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

function startResize(event: PointerEvent) {
  if (props.collapsed) return
  event.preventDefault()
  const startX = event.clientX
  const startW = panelWidth.value
  const onMove = (ev: PointerEvent) => {
    const next = startW + (startX - ev.clientX)
    panelWidth.value = Math.min(720, Math.max(340, next))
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
      <span v-if="!collapsed" class="dev-title">
        Inspect
        <span v-if="exchange" class="dev-mode">
          {{ exchange.mode === 'prototype' ? 'Prototype' : exchange.mode === 'pure' ? 'Pure' : 'Interactive' }} · {{ exchange.model === LOCAL_MODEL_ID ? 'Qwen-8B' : exchange.model }}
        </span>
        <span v-if="exchange?.segments" class="dev-badge">
          {{ exchange.segments.length }} spans
        </span>
      </span>
      <button type="button" class="icon-button" aria-label="Collapse inspector" @click="emit('toggle')">
        <PanelRight :size="16" :stroke-width="1.5" />
      </button>
    </div>

    <div v-if="!collapsed" class="dev-body">
      <p v-if="!exchange" class="dev-empty">Run Infer to capture this request.</p>
      <template v-else>
        <!-- Input Images -->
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

        <!-- Response Accordion (expanded by default, shows full text) -->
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

        <!-- Thinking Accordion (optional) -->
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

        <!-- Prompt Accordion (collapsed by default, expands to full text) -->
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
