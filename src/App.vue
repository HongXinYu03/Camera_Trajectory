<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import CanvasStage from './components/CanvasStage.vue'
import Toolbar from './components/Toolbar.vue'
import TopBar from './components/TopBar.vue'
import { smoothStroke } from './domain/smooth'
import type { Point2D } from './domain/types'

const imageUrl = ref<string | null>(null)
const stroke = ref<Point2D[] | null>(null)
const zoom = ref(1)
const fileEl = ref<HTMLInputElement | null>(null)

function clearStroke() {
  stroke.value = null
}

function useFile(file: File) {
  if (!file.type.startsWith('image/')) return
  if (imageUrl.value) URL.revokeObjectURL(imageUrl.value)
  imageUrl.value = URL.createObjectURL(file)
  clearStroke()
}

function onFileChange(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (file) useFile(file)
  if (fileEl.value) fileEl.value.value = ''
}

function onCommit(points: Point2D[]) {
  const smoothed = smoothStroke(points)
  stroke.value = smoothed.length >= 2 ? smoothed : null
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
      @request-import="fileEl?.click()"
      @import-file="useFile"
      @commit="onCommit"
      @zoom="zoom = $event"
    />
    <Toolbar :can-clear="!!stroke" @clear="clearStroke" />
  </div>
</template>
