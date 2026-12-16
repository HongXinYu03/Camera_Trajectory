<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { PanelRight } from 'lucide-vue-next'
import type { InferExchange } from '../domain/infer'
const props = defineProps<{
  collapsed: boolean
  imageUrl: string | null
  exchange: InferExchange | null
}>()
const emit = defineEmits<{ toggle: [] }>()

const compositeUrl = ref<string | null>(null)
const segmentMapUrl = ref<string | null>(null)

function replaceUrl(current: string | null, blob: Blob | undefined) {
  if (current) URL.revokeObjectURL(current)
  return blob ? URL.createObjectURL(blob) : null
}

watch(
  () => props.exchange,
  (exchange) => {
    compositeUrl.value = replaceUrl(compositeUrl.value, exchange?.composite)
    segmentMapUrl.value = replaceUrl(segmentMapUrl.value, exchange?.segmentMap)
  },
)
const preview = ref<{ src: string; title: string } | null>(null)

onMounted(() => window.addEventListener('keydown', onPreviewKey))
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onPreviewKey)
  if (compositeUrl.value) URL.revokeObjectURL(compositeUrl.value)
  if (segmentMapUrl.value) URL.revokeObjectURL(segmentMapUrl.value)
})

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
  <aside class="dev-panel" :class="{ collapsed }">
    <div class="dev-head">
      <span v-if="!collapsed">Inspect</span>
      <button type="button" class="icon-button" aria-label="Collapse inspector" @click="emit('toggle')">
        <PanelRight :size="16" :stroke-width="1.5" />
      </button>
    </div>
    <div v-if="!collapsed" class="dev-body">
      <p v-if="!exchange" class="dev-empty">Run Infer to capture this request.</p>
      <template v-else>
        <section class="dev-triple">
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
          <figure>
            <figcaption>Segments</figcaption>
            <button v-if="segmentMapUrl" type="button" class="dev-zoom" @click="openPreview(segmentMapUrl, 'Segments')">
              <img :src="segmentMapUrl" alt="" />
            </button>
          </figure>
        </section>
        <section>
          <h2>Segments <span>{{ exchange.segments.length }}</span></h2>
          <div class="dev-points">
            <span v-for="segment in exchange.segments" :key="segment.id">{{ segment.id }}</span>
          </div>
        </section>
        <section>
          <h2>Prompt</h2>
          <pre class="dev-long">{{ exchange.prompt }}</pre>
        </section>
        <section>
          <h2>Response</h2>
          <pre class="dev-long">{{ responseText }}</pre>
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
