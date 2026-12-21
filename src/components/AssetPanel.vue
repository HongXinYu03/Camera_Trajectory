<script setup lang="ts">
import { PanelLeft, Trash2 } from 'lucide-vue-next'
import { POSITION_META, sampleCanonicalSegment, segmentTransitionBridge } from '../domain/canonical'
import type { CanonicalSegment, MotionSegment, Point2D } from '../domain/types'

export interface SlideAsset {
  id: string
  name: string
  url: string
  stroke: Point2D[] | null
  spans: Point2D[][] | null
  segments: MotionSegment[] | null
  canonical: CanonicalSegment[] | null
}

const props = defineProps<{ slides: SlideAsset[]; activeId: string | null; collapsed: boolean }>()
const emit = defineEmits<{ select: [id: string]; add: []; remove: [id: string]; toggle: [] }>()

const colors = ['#3B6E8C', '#B86A45', '#3E7C6F', '#7B5B8C', '#A3843A', '#4E6E8C']

function path(points: Point2D[]) {
  return points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`).join(' ')
}

function segmentPath(slide: SlideAsset, segment: MotionSegment) {
  const points: Point2D[] = []
  for (let index = segment.startIndex; index <= segment.endIndex; index++) {
    const span = slide.spans?.[index]
    if (!span?.length) continue
    if (points.length === 0) points.push(...span)
    else points.push(...span.slice(1))
  }
  return path(points)
}
</script>

<template>
  <aside class="asset-panel" :class="{ collapsed }">
    <div class="asset-head">
      <span v-if="!collapsed">Assets</span>
      <button type="button" class="icon-button" aria-label="Collapse assets" @click="emit('toggle')">
        <PanelLeft :size="16" :stroke-width="1.5" />
      </button>
    </div>
    <div v-if="!collapsed" class="asset-list">
      <div
        v-for="(slide, index) in slides"
        :key="slide.id"
        class="asset-card"
        :class="{ active: slide.id === activeId }"
        role="button"
        tabindex="0"
        @click="emit('select', slide.id)"
        @keydown.enter="emit('select', slide.id)"
      >
        <span class="asset-index">{{ index + 1 }}</span>
        <span class="asset-thumb">
          <img :src="slide.url" alt="" />
          <button type="button" class="asset-remove" aria-label="Delete asset" @click.stop="emit('remove', slide.id)">
            <Trash2 :size="12" :stroke-width="1.5" />
          </button>
          <svg v-if="slide.stroke" viewBox="0 0 1 1" preserveAspectRatio="none">
            <template v-if="slide.canonical?.length">
              <template v-for="(seg, idx) in slide.canonical" :key="`b-${seg.id}`">
                <path
                  v-if="idx < slide.canonical.length - 1 && segmentTransitionBridge(seg, slide.canonical[idx + 1])"
                  :d="path(segmentTransitionBridge(seg, slide.canonical[idx + 1])!)"
                  fill="none"
                  :stroke="POSITION_META[slide.canonical[idx + 1].position].color"
                  stroke-width="0.011"
                  stroke-dasharray="0.02 0.014"
                  stroke-linecap="round"
                />
              </template>
              <path
                v-for="seg in slide.canonical"
                :key="seg.id"
                :d="path(sampleCanonicalSegment(seg))"
                fill="none"
                :stroke="POSITION_META[seg.position].color"
                stroke-width="0.014"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </template>
            <template v-else-if="slide.segments?.length">
              <path
                v-for="(segment, segmentIndex) in slide.segments"
                :key="segmentIndex"
                :d="segmentPath(slide, segment)"
                fill="none"
                :stroke="colors[segmentIndex % colors.length]"
                stroke-width="0.012"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </template>
            <path v-else :d="path(slide.stroke)" fill="none" stroke="#E23B3B" stroke-width="0.012" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </span>
      </div>
      <button type="button" class="asset-add" @click="emit('add')">Add image</button>
    </div>
  </aside>
</template>
