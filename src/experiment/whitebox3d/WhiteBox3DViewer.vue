<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { Box, Eye, Image as ImageIcon, Pause, Play, RotateCcw, Sparkles } from 'lucide-vue-next'
import type { Point2D, WhiteBoxOverlay } from '../../domain/types'

const props = defineProps<{
  overlay: WhiteBoxOverlay
  imageUrl: string | null
  stroke: Point2D[] | null
}>()

const emit = defineEmits<{
  backTo2d: []
}>()

const hostEl = ref<HTMLDivElement | null>(null)
const playing = ref(false)
const progress = ref(0)
const showBackdrop = ref(true)
const activePreset = ref<'iso' | 'initial' | 'top'>('iso')

type ProxyCategory = 'cylinder' | 'pole' | 'ribbon' | 'portal' | 'wall'

const PROXY_FILTER_ITEMS: { key: ProxyCategory; label: string }[] = [
  { key: 'cylinder', label: 'Volume' },
  { key: 'pole', label: 'Landmark' },
  { key: 'ribbon', label: 'Path' },
  { key: 'portal', label: 'Portal' },
  { key: 'wall', label: 'Wall' },
]

const proxyVisible = ref<Record<ProxyCategory, boolean>>({
  cylinder: true,
  pole: true,
  ribbon: true,
  portal: true,
  wall: true,
})

const allProxiesVisible = computed(() =>
  Object.values(proxyVisible.value).every(Boolean),
)

const proxyCounts = computed(() => {
  const counts: Record<ProxyCategory, number> = {
    cylinder: 0,
    pole: 0,
    ribbon: 0,
    portal: 0,
    wall: 0,
  }
  for (const p of props.overlay.scene_3d.proxies) {
    if (p.proxy_type in counts) counts[p.proxy_type as ProxyCategory] += 1
  }
  return counts
})

let renderer: THREE.WebGLRenderer | null = null
let scene: THREE.Scene | null = null
let camera: THREE.PerspectiveCamera | null = null
let controls: OrbitControls | null = null
let contentGroup: THREE.Group | null = null
let proxyGroups: Partial<Record<ProxyCategory, THREE.Group>> = {}
let bgMesh: THREE.Mesh | null = null
let droneMarker: THREE.Group | null = null
let rafId = 0
let resizeObserver: ResizeObserver | null = null
let allTrajPoints: THREE.Vector3[] = []
let sceneCenterZ = -18

const PROXY_PALE_YELLOW = 0xfde68a
const PROXY_YELLOW_EDGE = 0xd97706
const PROXY_YELLOW_LINE = 0xf59e0b

function toggleAllProxies() {
  const next = !allProxiesVisible.value
  proxyVisible.value = {
    cylinder: next,
    pole: next,
    ribbon: next,
    portal: next,
    wall: next,
  }
}

function toggleProxyCategory(key: ProxyCategory) {
  proxyVisible.value = { ...proxyVisible.value, [key]: !proxyVisible.value[key] }
}

const KIND_COLOR: Record<string, number> = {
  Orbit: 0xea580c,
  Spiral: 0x2563eb,
  Follow: 0x16a34a,
  Weave: 0x0891b2,
  Transition: 0x64748b,
}

const rawPathSvg = computed(() => {
  if (!props.stroke || props.stroke.length < 2) return ''
  return props.stroke.map((p, i) => `${i === 0 ? 'M' : 'L'}${(p.x * 100).toFixed(2)},${(p.y * 100).toFixed(2)}`).join(' ')
})

function pointsToSvg(pts: [number, number][]): string {
  if (pts.length < 2) return ''
  return pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${(p[0] * 100).toFixed(2)},${(p[1] * 100).toFixed(2)}`).join(' ')
}

function alignMeshToVector(mesh: THREE.Object3D, upVec: THREE.Vector3) {
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), upVec.clone().normalize())
  mesh.quaternion.copy(q)
}

function setCameraPreset(preset: 'iso' | 'initial' | 'top') {
  if (!camera || !controls) return
  activePreset.value = preset
  const camInfo = props.overlay.scene_3d.camera
  const dist = Math.max(10, Math.abs(sceneCenterZ))
  if (preset === 'initial') {
    camera.fov = camInfo.fov_y_deg || 48
    camera.updateProjectionMatrix()
    camera.position.set(camInfo.pos[0], camInfo.pos[1], camInfo.pos[2])
    controls.target.set(camInfo.pos[0], camInfo.pos[1], sceneCenterZ)
  } else if (preset === 'top') {
    camera.position.set(0, dist * 1.35, sceneCenterZ + 0.01)
    controls.target.set(0, -dist * 0.15, sceneCenterZ)
  } else {
    camera.position.set(dist * 0.65, dist * 0.45, dist * 0.35)
    controls.target.set(0, -dist * 0.12, sceneCenterZ)
  }
  controls.update()
}

function updateDroneAtProgress(t: number) {
  if (!droneMarker || allTrajPoints.length < 2) return
  const clamped = Math.max(0, Math.min(1, t))
  const idxF = clamped * (allTrajPoints.length - 1)
  const i0 = Math.floor(idxF)
  const i1 = Math.min(allTrajPoints.length - 1, i0 + 1)
  const alpha = idxF - i0
  const pos = new THREE.Vector3().lerpVectors(allTrajPoints[i0], allTrajPoints[i1], alpha)
  droneMarker.position.copy(pos)
  const lookIdx = Math.min(allTrajPoints.length - 1, i0 + 3)
  if (lookIdx > i0) droneMarker.lookAt(allTrajPoints[lookIdx])
}

function rebuildSceneContent() {
  if (!scene || !contentGroup) return
  while (contentGroup.children.length > 0) contentGroup.remove(contentGroup.children[0])
  allTrajPoints = []
  bgMesh = null

  const camInfo = props.overlay.scene_3d.camera
  const depths: number[] = []
  for (const p of props.overlay.scene_3d.proxies) {
    if (p.base_center) depths.push(Math.abs(p.base_center[2]))
    if (p.portal_center) depths.push(Math.abs(p.portal_center[2]))
    if (p.p1 && p.p2) depths.push(Math.abs(0.5 * (p.p1[2] + p.p2[2])))
  }
  depths.sort((a, b) => a - b)
  const medD = depths.length ? depths[Math.floor(depths.length * 0.5)] : 18
  const maxD = depths.length ? depths[depths.length - 1] : 45
  sceneCenterZ = -medD

  // Subtle camera origin gizmo
  const camMarker = new THREE.Mesh(
    new THREE.SphereGeometry(Math.max(0.16, medD * 0.012), 14, 14),
    new THREE.MeshStandardMaterial({ color: 0x0f172a }),
  )
  camMarker.position.set(camInfo.pos[0], camInfo.pos[1], camInfo.pos[2])
  contentGroup.add(camMarker)

  // Toggleable 2D image backdrop plane aligned with camera frustum (matches output-antigravity threejs_viewer)
  if (props.imageUrl) {
    const bgDepth = Math.min(maxD * 1.18, 1200)
    const fovRad = THREE.MathUtils.degToRad((camInfo.fov_y_deg || 48) * 0.5)
    const bgH = 2 * bgDepth * Math.tan(fovRad)
    const aspect = camInfo.aspect ?? (camInfo.width / Math.max(1, camInfo.height))
    const bgW = bgH * aspect
    const tex = new THREE.TextureLoader().load(props.imageUrl)
    tex.colorSpace = THREE.SRGBColorSpace
    bgMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(bgW, bgH),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.78, side: THREE.DoubleSide }),
    )
    bgMesh.position.set(camInfo.pos[0], camInfo.pos[1], camInfo.pos[2] - bgDepth)
    bgMesh.visible = showBackdrop.value
    contentGroup.add(bgMesh)
  }

  // Render all 5 types of 3D proxies in unified pale yellow, grouped by type for instant visibility toggles
  proxyGroups = {
    cylinder: new THREE.Group(),
    pole: new THREE.Group(),
    ribbon: new THREE.Group(),
    portal: new THREE.Group(),
    wall: new THREE.Group(),
  }
  for (const key of Object.keys(proxyGroups) as ProxyCategory[]) {
    const grp = proxyGroups[key]!
    grp.visible = proxyVisible.value[key]
    contentGroup.add(grp)
  }

  for (const proxy of props.overlay.scene_3d.proxies) {
    const targetGrp = proxyGroups[proxy.proxy_type as ProxyCategory] ?? contentGroup
    if (proxy.proxy_type === 'cylinder' || proxy.proxy_type === 'pole') {
      const r = proxy.radius ?? 0.6
      const h = proxy.height ?? 2.5
      const base = new THREE.Vector3(...(proxy.base_center ?? [0, 0, -15]))
      const axis = new THREE.Vector3(...(proxy.axis ?? [0, 1, 0])).normalize()
      const geo = new THREE.CylinderGeometry(r, r, h, 24)
      const mat = new THREE.MeshStandardMaterial({
        color: PROXY_PALE_YELLOW,
        transparent: true,
        opacity: 0.44,
        roughness: 0.55,
      })
      const mesh = new THREE.Mesh(geo, mat)
      mesh.position.copy(base).addScaledVector(axis, h * 0.5)
      alignMeshToVector(mesh, axis)
      targetGrp.add(mesh)
      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(geo),
        new THREE.LineBasicMaterial({ color: PROXY_YELLOW_EDGE, transparent: true, opacity: 0.65 }),
      )
      edges.position.copy(mesh.position)
      edges.quaternion.copy(mesh.quaternion)
      targetGrp.add(edges)
    } else if (proxy.proxy_type === 'portal') {
      const c = new THREE.Vector3(...(proxy.portal_center ?? [0, 0, -15]))
      const nPass = new THREE.Vector3(...(proxy.n_pass ?? [0, 0, -1])).normalize()
      const w = proxy.width ?? 2.5
      const h = proxy.height ?? 3.0
      const ringR = Math.max(0.24, Math.min(w * 0.28, h * 0.28, medD * 0.045))
      const tubeR = Math.max(0.045, ringR * 0.14)
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(ringR, tubeR, 14, 36),
        new THREE.MeshStandardMaterial({
          color: PROXY_PALE_YELLOW,
          emissive: PROXY_YELLOW_LINE,
          emissiveIntensity: 0.15,
          transparent: true,
          opacity: 0.78,
          roughness: 0.4,
        }),
      )
      ring.position.copy(c)
      ring.quaternion.copy(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), nPass))
      targetGrp.add(ring)
    } else if (proxy.proxy_type === 'ribbon' && proxy.points_3d && proxy.points_3d.length >= 2) {
      const vecs = proxy.points_3d.map((p) => new THREE.Vector3(p[0], p[1], p[2]))
      const closed = Boolean(proxy.closed)
      const curve = new THREE.CatmullRomCurve3(vecs, closed)
      const rad = Math.max(0.05, Math.min(0.22, medD * 0.0065))
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, Math.max(32, vecs.length * 2), rad, 8, closed),
        new THREE.MeshStandardMaterial({ color: PROXY_PALE_YELLOW, transparent: true, opacity: 0.8 }),
      )
      targetGrp.add(tube)
    } else if (proxy.proxy_type === 'wall' && proxy.p1 && proxy.p2) {
      const p1 = new THREE.Vector3(...proxy.p1)
      const p2 = new THREE.Vector3(...proxy.p2)
      const u = new THREE.Vector3(...(proxy.up ?? [0, 1, 0])).normalize()
      const span = p2.clone().sub(p1)
      const len = span.length()
      const h = proxy.height ?? 6.0
      if (len > 0.15) {
        const geo = new THREE.BoxGeometry(len, h, Math.max(0.15, len * 0.015))
        const mat = new THREE.MeshStandardMaterial({
          color: PROXY_PALE_YELLOW,
          transparent: true,
          opacity: 0.22,
        })
        const mesh = new THREE.Mesh(geo, mat)
        const mid = p1.clone().add(p2).multiplyScalar(0.5).addScaledVector(u, h * 0.5)
        mesh.position.copy(mid)
        const xAxis = span.clone().normalize()
        const zAxis = new THREE.Vector3().crossVectors(xAxis, u).normalize()
        const yAxis = new THREE.Vector3().crossVectors(zAxis, xAxis).normalize()
        mesh.setRotationFromMatrix(new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis))
        targetGrp.add(mesh)
      }
    }
  }

  // Render 4+1 optimized 3D camera trajectory segments
  const trajRadiusBase = Math.max(0.08, Math.min(0.22, medD * 0.0085))
  for (const seg of props.overlay.segments) {
    if (!seg.points_3d || seg.points_3d.length < 2) continue
    const vecs = seg.points_3d.map((p) => new THREE.Vector3(p[0], p[1], p[2]))
    allTrajPoints.push(...vecs)
    const curve = new THREE.CatmullRomCurve3(vecs)
    const color = KIND_COLOR[seg.kind] ?? 0xef4444
    const radius = seg.kind === 'Transition' ? trajRadiusBase * 0.65 : trajRadiusBase
    const tubeGeo = new THREE.TubeGeometry(curve, Math.max(24, vecs.length * 2), radius, 10, false)
    const tubeMat = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.3,
      metalness: 0.08,
      transparent: seg.kind === 'Transition',
      opacity: seg.kind === 'Transition' ? 0.72 : 1.0,
    })
    contentGroup.add(new THREE.Mesh(tubeGeo, tubeMat))
  }

  // Animated flying camera indicator along C*(u; Theta*)
  droneMarker = new THREE.Group()
  const markerR = Math.max(0.2, medD * 0.014)
  const body = new THREE.Mesh(
    new THREE.SphereGeometry(markerR, 16, 16),
    new THREE.MeshStandardMaterial({ color: 0xef4444 }),
  )
  const nose = new THREE.Mesh(
    new THREE.ConeGeometry(markerR * 0.8, markerR * 2.1, 12),
    new THREE.MeshStandardMaterial({ color: 0xf59e0b }),
  )
  nose.rotation.x = Math.PI / 2
  nose.position.z = markerR * 1.4
  droneMarker.add(body, nose)
  contentGroup.add(droneMarker)
  updateDroneAtProgress(progress.value)
}

function initThree() {
  const el = hostEl.value
  if (!el) return
  scene = new THREE.Scene()
  scene.background = new THREE.Color(0xffffff)

  camera = new THREE.PerspectiveCamera(48, el.clientWidth / Math.max(1, el.clientHeight), 0.1, 3000)
  renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.setSize(el.clientWidth, el.clientHeight)
  el.appendChild(renderer.domElement)

  controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.dampingFactor = 0.08

  scene.add(new THREE.AmbientLight(0xffffff, 0.85))
  const dir = new THREE.DirectionalLight(0xffffff, 0.85)
  dir.position.set(20, 40, 20)
  scene.add(dir)

  contentGroup = new THREE.Group()
  scene.add(contentGroup)
  rebuildSceneContent()
  setCameraPreset('iso')

  resizeObserver = new ResizeObserver(() => {
    if (!hostEl.value || !renderer || !camera) return
    const w = hostEl.value.clientWidth
    const h = Math.max(1, hostEl.value.clientHeight)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    renderer.setSize(w, h)
  })
  resizeObserver.observe(el)

  const tick = () => {
    rafId = requestAnimationFrame(tick)
    if (playing.value) {
      progress.value = (progress.value + 0.004) % 1
      updateDroneAtProgress(progress.value)
    }
    controls?.update()
    if (renderer && scene && camera) renderer.render(scene, camera)
  }
  tick()
}

watch(progress, (v) => updateDroneAtProgress(v))
watch(showBackdrop, (v) => {
  if (bgMesh) bgMesh.visible = v
})
watch(
  proxyVisible,
  (vis) => {
    for (const key of Object.keys(vis) as ProxyCategory[]) {
      const grp = proxyGroups[key]
      if (grp) grp.visible = vis[key]
    }
  },
  { deep: true },
)
watch(
  () => props.overlay,
  () => rebuildSceneContent(),
  { deep: true },
)

onMounted(() => initThree())
onBeforeUnmount(() => {
  cancelAnimationFrame(rafId)
  resizeObserver?.disconnect()
  controls?.dispose()
  renderer?.dispose()
  if (renderer?.domElement.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement)
})
</script>

<template>
  <div class="wb3d-stage">
    <div ref="hostEl" class="wb3d-canvas-host" />

    <!-- Top-left 3D HUD: diagnostics + preset views + backdrop toggle -->
    <div class="wb3d-hud-top">
      <div class="wb3d-badge">
        <Box :size="14" />
        <span>3D Proxy Stage · Scene {{ overlay.scene_id }}</span>
        <span class="wb3d-sep">|</span>
        <span>E={{ overlay.total_energy.toFixed(2) }}</span>
        <span class="wb3d-sep">|</span>
        <span :class="overlay.min_clearance_m >= 0 ? 'ok' : 'warn'">
          minSDF {{ overlay.min_clearance_m.toFixed(2) }}m
        </span>
        <span class="wb3d-sep">|</span>
        <span>{{ overlay.elapsed_ms.toFixed(0) }}ms</span>
      </div>
      <div class="wb3d-presets">
        <button type="button" :class="{ active: activePreset === 'iso' }" @click="setCameraPreset('iso')">
          <Sparkles :size="13" /> 斜俯视 3D
        </button>
        <button type="button" :class="{ active: activePreset === 'initial' }" @click="setCameraPreset('initial')">
          <Eye :size="13" /> 对齐初始相机
        </button>
        <button type="button" :class="{ active: activePreset === 'top' }" @click="setCameraPreset('top')">
          <RotateCcw :size="13" /> 顶视图
        </button>
        <button type="button" :class="{ active: showBackdrop }" @click="showBackdrop = !showBackdrop">
          <ImageIcon :size="13" /> 原图底板
        </button>
      </div>
      <div class="wb3d-proxy-filters">
        <button type="button" :class="{ active: allProxiesVisible }" @click="toggleAllProxies">
          全部 Proxy
        </button>
        <button
          v-for="item in PROXY_FILTER_ITEMS"
          :key="item.key"
          type="button"
          :class="{ active: proxyVisible[item.key], empty: proxyCounts[item.key] === 0 }"
          :disabled="proxyCounts[item.key] === 0"
          @click="toggleProxyCategory(item.key)"
        >
          <span class="pf-dot" />
          {{ item.label }}
          <span class="pf-cnt">{{ proxyCounts[item.key] }}</span>
        </button>
      </div>
    </div>

    <!-- Bottom-left playback bar + legend -->
    <div class="wb3d-playback">
      <button type="button" class="wb3d-play-btn" @click="playing = !playing">
        <Pause v-if="playing" :size="14" />
        <Play v-else :size="14" />
      </button>
      <input v-model.number="progress" type="range" min="0" max="1" step="0.005" class="wb3d-scrubber" />
      <div class="wb3d-legend">
        <span class="leg"><i style="background:#ea580c" />Orbit</span>
        <span class="leg"><i style="background:#2563eb" />Spiral</span>
        <span class="leg"><i style="background:#16a34a" />Follow</span>
        <span class="leg"><i style="background:#0891b2" />Weave</span>
        <span class="leg"><i style="background:#64748b" />Trans</span>
      </div>
    </div>

    <!-- Bottom-right 2D Sketch PiP Thumbnail: click to return to 2D drawing view -->
    <button type="button" class="wb3d-pip-2d" title="点击返回 2D 笔触绘制界面" @click="emit('backTo2d')">
      <div class="wb3d-pip-thumb">
        <img v-if="imageUrl" :src="imageUrl" alt="2D sketch preview" />
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" class="wb3d-pip-svg">
          <path
            v-if="rawPathSvg"
            :d="rawPathSvg"
            fill="none"
            stroke="#ef4444"
            stroke-width="2"
            stroke-opacity="0.45"
            stroke-linecap="round"
          />
          <template v-for="span in overlay.reprojected_spans" :key="`pip-${span.index}`">
            <path
              v-for="(run, rIdx) in span.runs"
              :key="`pip-${span.index}-${rIdx}`"
              :d="pointsToSvg(run.points_2d)"
              fill="none"
              :stroke="span.color"
              stroke-width="2.2"
              :stroke-dasharray="run.occluded ? '3 2.5' : undefined"
              stroke-linecap="round"
            />
          </template>
        </svg>
      </div>
      <div class="wb3d-pip-label">点击返回 2D 笔触编辑</div>
    </button>
  </div>
</template>

<style scoped>
.wb3d-stage {
  position: relative;
  flex: 1;
  width: 100%;
  height: 100%;
  min-height: 0;
  background: #ffffff;
  overflow: hidden;
}
.wb3d-canvas-host {
  width: 100%;
  height: 100%;
}
.wb3d-hud-top {
  position: absolute;
  top: 14px;
  left: 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  pointer-events: none;
}
.wb3d-badge {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 6px 12px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.94);
  border: 1px solid #e2e8f0;
  color: #0f172a;
  font-size: 12px;
  font-weight: 600;
  box-shadow: 0 4px 14px rgba(15, 23, 42, 0.08);
  backdrop-filter: blur(8px);
  pointer-events: auto;
}
.wb3d-sep {
  opacity: 0.3;
}
.wb3d-badge .ok {
  color: #16a34a;
}
.wb3d-badge .warn {
  color: #d97706;
}
.wb3d-presets {
  display: inline-flex;
  gap: 6px;
  pointer-events: auto;
}
.wb3d-presets button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border-radius: 8px;
  border: 1px solid #cbd5e1;
  background: rgba(255, 255, 255, 0.94);
  color: #334155;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
}
.wb3d-presets button.active {
  background: #0f172a;
  color: #fff;
  border-color: #0f172a;
}
.wb3d-proxy-filters {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 5px;
  pointer-events: auto;
}
.wb3d-proxy-filters button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 9px;
  border-radius: 7px;
  border: 1px solid #e2e8f0;
  background: rgba(255, 255, 255, 0.86);
  color: #64748b;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}
.wb3d-proxy-filters button.active {
  background: #fef9c3;
  color: #854d0e;
  border-color: #facc15;
}
.wb3d-proxy-filters button.empty {
  opacity: 0.4;
  cursor: default;
}
.pf-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #facc15;
  border: 1px solid #ca8a04;
}
.pf-cnt {
  font-size: 10px;
  opacity: 0.72;
}
.wb3d-playback {
  position: absolute;
  left: 14px;
  bottom: 16px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.94);
  border: 1px solid #cbd5e1;
  box-shadow: 0 4px 16px rgba(15, 23, 42, 0.08);
}
.wb3d-play-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 7px;
  border: none;
  background: #0f172a;
  color: #fff;
  cursor: pointer;
}
.wb3d-scrubber {
  width: 140px;
  accent-color: #2563eb;
}
.wb3d-legend {
  display: inline-flex;
  gap: 8px;
  font-size: 11px;
  font-weight: 600;
  color: #475569;
}
.leg {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.leg i {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
}
.wb3d-pip-2d {
  position: absolute;
  right: 16px;
  bottom: 16px;
  width: 210px;
  padding: 6px;
  border-radius: 12px;
  border: 1.5px solid #cbd5e1;
  background: rgba(255, 255, 255, 0.96);
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.14);
  cursor: pointer;
  transition: transform 0.15s ease, border-color 0.15s ease;
  text-align: left;
}
.wb3d-pip-2d:hover {
  transform: translateY(-2px);
  border-color: #2563eb;
}
.wb3d-pip-thumb {
  position: relative;
  width: 100%;
  aspect-ratio: 4 / 3;
  border-radius: 7px;
  overflow: hidden;
  background: #e2e8f0;
}
.wb3d-pip-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.wb3d-pip-svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.wb3d-pip-label {
  margin-top: 5px;
  text-align: center;
  font-size: 11px;
  font-weight: 700;
  color: #1e293b;
}
</style>
