<script setup lang="ts">
import { Cpu, ImagePlus, Layers } from 'lucide-vue-next'
import {
  VLM_MODEL_OPTIONS,
  WHITEBOX_SCENE_OPTIONS,
  type WhiteBoxSceneChoice,
} from '../experiment/whitebox3d'

defineProps<{
  zoom: number
  sceneId: WhiteBoxSceneChoice
  vlmModel: string
}>()
const emit = defineEmits<{
  import: []
  selectScene: [id: WhiteBoxSceneChoice]
  selectModel: [model: string]
}>()
</script>

<template>
  <header class="topbar">
    <div class="topbar-side">
      <span class="project-name">Content-Aware Sketch</span>
      <button type="button" @click="emit('import')">
        <ImagePlus :size="16" :stroke-width="1.5" />
        Import
      </button>
      <label class="topbar-scene" title="选择预置 3D Proxy 实验场景">
        <Layers :size="14" :stroke-width="1.6" />
        <select
          class="topbar-scene-select"
          aria-label="Experiment scene"
          :value="sceneId"
          @change="emit('selectScene', ($event.target as HTMLSelectElement).value as WhiteBoxSceneChoice)"
        >
          <option v-for="item in WHITEBOX_SCENE_OPTIONS" :key="item.id" :value="item.id">
            {{ item.label }}
          </option>
        </select>
      </label>
      <label class="topbar-scene" title="选择 Navigator Step 1 切段绑定的 VLM 模型">
        <Cpu :size="14" :stroke-width="1.6" />
        <select
          class="topbar-scene-select"
          aria-label="VLM model"
          :value="vlmModel"
          @change="emit('selectModel', ($event.target as HTMLSelectElement).value)"
        >
          <option v-for="item in VLM_MODEL_OPTIONS" :key="item.id" :value="item.id">
            {{ item.label }}
          </option>
        </select>
      </label>
    </div>
    <span class="zoom">{{ Math.round(zoom * 100) }}%</span>
  </header>
</template>
