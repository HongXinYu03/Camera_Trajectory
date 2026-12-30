import { projectPointToRailT, sampleCanonicalSegment } from '../../domain/canonical'
import { clampPoint } from '../../domain/smooth'
import type {
  CanonicalFollow,
  CanonicalOrbit,
  CanonicalSegment,
  CanonicalSpiral,
  CanonicalTransition,
  CanonicalWeave,
  Point2D,
  PositionType,
  WhiteBoxOverlay,
} from '../../domain/types'

export const WHITEBOX3D_ENABLED = import.meta.env.VITE_ENABLE_WHITEBOX3D !== 'false'

export type WhiteBoxSceneChoice = 'auto' | '1' | '2' | '3' | '4' | '5'

export interface VlmModelOption {
  id: string
  label: string
}

const configuredVlmModels: string[] = typeof __API_MODELS__ !== 'undefined' ? __API_MODELS__ : []

export const VLM_MODEL_OPTIONS: VlmModelOption[] = [
  ...(configuredVlmModels.length
    ? configuredVlmModels.map((id) => ({ id, label: id }))
    : [{ id: 'qwen4-max', label: 'qwen4-max' }]),
  { id: 'heuristic', label: 'Local Heuristic (No VLM)' },
]

export const WHITEBOX_SCENE_OPTIONS: { id: WhiteBoxSceneChoice; label: string }[] = [
  { id: 'auto', label: 'Scene: Auto' },
  { id: '1', label: '1. 巴黎广场 (Paris)' },
  { id: '2', label: '2. 咖啡馆 (Cafe)' },
  { id: '3', label: '3. 埃菲尔铁塔 (Eiffel)' },
  { id: '4', label: '4. 乡间公路 (Road)' },
  { id: '5', label: '5. 中式园林 (Garden)' },
]

export interface SegmentHintPayload {
  kind: PositionType
  proxy_node_id: string | null
  sub_stroke_2d: [number, number][]
  turns_hint?: number
  sigma_hint?: number
  radius_2d_hint?: number
  rise_2d_hint?: number
}

export interface ProxyAnchor2D {
  node_id: string
  label: string
  proxy_type: WhiteBoxOverlay['scene_3d']['proxies'][number]['proxy_type']
  center: Point2D
}

const COMPATIBLE_PROXY_TYPES: Record<PositionType, string[]> = {
  Orbit: ['cylinder', 'pole'],
  Spiral: ['pole', 'cylinder'],
  Follow: ['ribbon'],
  Weave: ['portal'],
  Transition: [],
}

export function getCompatibleProxyAnchors(
  overlay: WhiteBoxOverlay | null | undefined,
  position: PositionType,
): ProxyAnchor2D[] {
  if (!overlay) return []
  const allowed = COMPATIBLE_PROXY_TYPES[position] ?? []
  if (!allowed.length) return []
  const out: ProxyAnchor2D[] = []
  for (const p of overlay.scene_3d.proxies) {
    if (!allowed.includes(p.proxy_type) || !p.center_2d) continue
    out.push({
      node_id: p.node_id,
      label: p.label,
      proxy_type: p.proxy_type,
      center: clampPoint({ x: p.center_2d[0], y: p.center_2d[1] }),
    })
  }
  return out
}

export function snapPointToCompatibleProxy(
  overlay: WhiteBoxOverlay | null | undefined,
  position: PositionType,
  target: Point2D,
): ProxyAnchor2D | null {
  const anchors = getCompatibleProxyAnchors(overlay, position)
  if (!anchors.length) return null
  let best = anchors[0]
  let bestD = Infinity
  for (const a of anchors) {
    const d = Math.hypot(a.center.x - target.x, a.center.y - target.y)
    if (d < bestD) {
      bestD = d
      best = a
    }
  }
  return best
}

export function detectSceneId(fileName: string, choice: WhiteBoxSceneChoice): string {
  if (choice !== 'auto') return choice
  const lower = fileName.toLowerCase()
  if (lower.includes('garden') || /\b5\b|^5\./.test(lower)) return '5'
  if (lower.includes('eiffel') || /\b3\b|^3\./.test(lower)) return '3'
  if (lower.includes('cafe') || /\b2\b|^2\./.test(lower)) return '2'
  if (lower.includes('road') || /\b4\b|^4\./.test(lower)) return '4'
  return '1'
}

export async function fetchPresetSceneImage(sceneId: string): Promise<File | null> {
  try {
    const resp = await fetch(`/api/backend/surveyor/scene/${sceneId}/image`)
    if (!resp.ok) return null
    const blob = await resp.blob()
    const ext = blob.type.includes('jpeg') ? 'jpg' : 'png'
    return new File([blob], `${sceneId}.${ext}`, { type: blob.type || 'image/png' })
  } catch {
    return null
  }
}

export async function runWhiteBoxOptimize(
  fileName: string,
  stroke: Point2D[],
  sceneChoice: WhiteBoxSceneChoice = 'auto',
  prevParams: number[] | null = null,
  editedIndices: number[] | null = null,
  roundIndex = 1,
  signal?: AbortSignal,
  segmentsHint?: SegmentHintPayload[] | null,
  vlmModel?: string | null,
): Promise<WhiteBoxOverlay> {
  const sceneId = detectSceneId(fileName, sceneChoice)
  const useVlm = vlmModel !== 'heuristic'
  const resp = await fetch('/api/backend/navigator/optimize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      scene_id: sceneId,
      depth_mode: 'auto',
      use_vlm: useVlm,
      model: useVlm && vlmModel ? vlmModel : undefined,
      stroke_2d: stroke.map((p) => [p.x, p.y]),
      prev_params: prevParams,
      edited_indices: editedIndices,
      round_index: roundIndex,
      segments_hint: segmentsHint ?? undefined,
    }),
  })
  const data = await resp.json().catch(() => ({}))
  if (!resp.ok || !data.ok) {
    throw new Error(
      data.error ||
        `Unified backend unavailable (HTTP ${resp.status}). Start: ./backend/run.sh`,
    )
  }
  return data as WhiteBoxOverlay
}

function flattenSpanPoints(overlay: WhiteBoxOverlay, segIndex: number): Point2D[] {
  const span = overlay.reprojected_spans.find((s) => s.index === segIndex)
  if (!span) return []
  const pts: Point2D[] = []
  for (const run of span.runs) {
    for (const [x, y] of run.points_2d) {
      const p = clampPoint({ x, y })
      const prev = pts[pts.length - 1]
      if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 1e-4) pts.push(p)
    }
  }
  return pts
}

function sampleAnchors(pts: Point2D[], count: number): Point2D[] {
  if (pts.length <= count) return pts.map((p) => ({ ...p }))
  const out: Point2D[] = []
  for (let i = 0; i < count; i++) {
    const idx = Math.round((i * (pts.length - 1)) / Math.max(1, count - 1))
    out.push({ ...pts[idx] })
  }
  return out
}

function toPositionType(kind: string): PositionType {
  if (kind === 'Orbit' || kind === 'Spiral' || kind === 'Follow' || kind === 'Weave' || kind === 'Transition') {
    return kind
  }
  return 'Transition'
}

/**
 * Slice the user's raw 2D stroke by normalized arc-length [t0, t1].
 */
function sliceStrokeByT(stroke: Point2D[], t0: number, t1: number): Point2D[] {
  if (stroke.length < 2) return stroke.map((p) => ({ ...p }))
  const cum: number[] = [0]
  for (let i = 1; i < stroke.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(stroke[i].x - stroke[i - 1].x, stroke[i].y - stroke[i - 1].y))
  }
  const total = cum[cum.length - 1]
  if (total < 1e-6) return stroke.map((p) => ({ ...p }))
  const s0 = Math.max(0, Math.min(1, t0)) * total
  const s1 = Math.max(s0 + 1e-4, Math.min(1, t1) * total)
  const out: Point2D[] = []
  const n = 24
  for (let k = 0; k < n; k++) {
    const target = s0 + ((s1 - s0) * k) / (n - 1)
    let idx = 1
    while (idx < cum.length - 1 && cum[idx] < target) idx++
    const segLen = Math.max(1e-8, cum[idx] - cum[idx - 1])
    const alpha = Math.max(0, Math.min(1, (target - cum[idx - 1]) / segLen))
    out.push(
      clampPoint({
        x: stroke[idx - 1].x + (stroke[idx].x - stroke[idx - 1].x) * alpha,
        y: stroke[idx - 1].y + (stroke[idx].y - stroke[idx - 1].y) * alpha,
      }),
    )
  }
  return out
}

/**
 * Bridge Round-1 VLM segmentation + 3D Proxy info into clean, faithful 2D direct-manipulation
 * CanonicalSegment[] handles. Prefer the user's actual sliced 2D stroke so 2D handles stay
 * strictly faithful to the user's drawing (never warped by 3D optimization drift).
 */
export function whiteboxToCanonical(
  overlay: WhiteBoxOverlay,
  rawStroke?: Point2D[] | null,
): CanonicalSegment[] {
  const proxyLabelMap = new Map<string, string>()
  for (const p of overlay.scene_3d.proxies) {
    proxyLabelMap.set(p.node_id, p.label)
  }

  // If VLM produced clean semantic segments, use them directly so 2D doesn't get bloated with extra transitions
  const useVlmSlices = !!(overlay.vlm_segments?.length && rawStroke && rawStroke.length >= 2)
  const sourceList = useVlmSlices
    ? overlay.vlm_segments!.map((vs, idx) => ({
        index: idx,
        kind: vs.kind,
        proxy_node_id: vs.proxy_node_id,
        pts: sliceStrokeByT(rawStroke!, vs.t_start, vs.t_end),
        params: undefined as number[] | undefined,
        clockwise: vs.direction !== 'ccw',
      }))
    : overlay.segments.map((seg) => ({
        index: seg.index,
        kind: seg.kind,
        proxy_node_id: seg.proxy_node_id,
        pts: flattenSpanPoints(overlay, seg.index),
        params: seg.params,
        clockwise: (seg.params?.[3] ?? 1) >= 0,
      }))

  return sourceList.map((seg, i): CanonicalSegment => {
    const position = toPositionType(seg.kind)
    const safePts: Point2D[] =
      seg.pts.length >= 2
        ? seg.pts
        : [
            { x: 0.35 + i * 0.05, y: 0.6 },
            { x: 0.45 + i * 0.05, y: 0.5 },
          ]
    const start = safePts[0]
    const end = safePts[safePts.length - 1]
    const subject = (seg.proxy_node_id && proxyLabelMap.get(seg.proxy_node_id)) || seg.proxy_node_id || undefined
    const base = {
      id: `wb-seg-${seg.index}`,
      orientation: position === 'Orbit' || position === 'Spiral' ? ('Aim' as const) : ('Forward' as const),
      targetSubject: subject,
      proxyNodeId: seg.proxy_node_id,
      rawSubStroke: safePts,
    }

    if (position === 'Orbit' || position === 'Spiral') {
      let minX = 1, maxX = 0, minY = 1, maxY = 0
      for (const p of safePts) {
        if (p.x < minX) minX = p.x
        if (p.x > maxX) maxX = p.x
        if (p.y < minY) minY = p.y
        if (p.y > maxY) maxY = p.y
      }
      const boundProxy = seg.proxy_node_id
        ? overlay.scene_3d.proxies.find((p) => p.node_id === seg.proxy_node_id)
        : undefined
      const cx = boundProxy?.center_2d ? boundProxy.center_2d[0] : (minX + maxX) * 0.5
      const cy = boundProxy?.center_2d
        ? boundProxy.center_2d[1]
        : position === 'Spiral'
          ? maxY - (maxY - minY) * 0.16
          : (minY + maxY) * 0.5
      const rx = Math.max(0.035, Math.min(0.28, (maxX - minX) * 0.5))
      const ry = Math.max(0.015, Math.min(0.14, position === 'Spiral' ? rx * 0.34 : (maxY - minY) * 0.45))
      const rise = position === 'Spiral' ? Math.max(0.05, Math.min(0.32, (maxY - minY) * 0.78)) : 0
      const turns =
        position === 'Spiral'
          ? Math.max(1.0, Math.min(3.5, seg.params ? Math.abs((seg.params[3] ?? Math.PI * 2.5) / (Math.PI * 2)) : 1.5))
          : Math.max(0.5, Math.min(1.5, seg.params ? Math.abs(((seg.params[2] ?? Math.PI) - (seg.params[1] ?? 0)) / (Math.PI * 2)) : 0.9))
      const startAngle = Math.atan2((start.y - cy) / Math.max(0.01, ry), (start.x - cx) / Math.max(0.01, rx))
      const radial: CanonicalOrbit | CanonicalSpiral = {
        ...base,
        position,
        center: clampPoint({ x: cx, y: cy }),
        targetAnchor: clampPoint({ x: cx, y: cy }),
        rx,
        ry,
        startAngle,
        turns,
        rise,
        clockwise: seg.clockwise,
        descending: position === 'Spiral' && start.y < end.y,
      }
      return radial
    }

    if (position === 'Weave') {
      const p1 = safePts[Math.floor(safePts.length * 0.33)] ?? start
      const p2 = safePts[Math.floor(safePts.length * 0.67)] ?? end
      const weave: CanonicalWeave = {
        ...base,
        position: 'Weave',
        start,
        end,
        peaks: [p1, p2],
      }
      return weave
    }

    if (position === 'Follow') {
      const anchors = sampleAnchors(safePts, 5)
      const wf = seg.proxy_node_id
        ? overlay.wireframes_2d.find((w) => w.node_id === seg.proxy_node_id && w.lines.length > 0)
        : undefined
      const rawRail = wf?.lines[0]
      if (rawRail && rawRail.length >= 2) {
        const railPts = rawRail.map(([x, y]) => clampPoint({ x, y }))
        const guideRail = sampleAnchors(railPts, Math.min(16, Math.max(4, railPts.length)))
        const pStart = projectPointToRailT(guideRail, start)
        const pEnd = projectPointToRailT(guideRail, end)
        let t0 = pStart.t
        let t1 = pEnd.t
        if (Math.abs(t1 - t0) < 0.08) {
          t0 = Math.max(0, Math.min(t0, t1) - 0.05)
          t1 = Math.min(1, Math.max(t0, t1) + 0.05)
        }
        const follow: CanonicalFollow = {
          ...base,
          position: 'Follow',
          anchors,
          guideRail,
          railRange: [t0, t1],
          railOffset: 0,
        }
        return follow
      }
      const follow: CanonicalFollow = {
        ...base,
        position: 'Follow',
        anchors,
      }
      return follow
    }

    const trans: CanonicalTransition = {
      ...base,
      position: 'Transition',
      start,
      end,
    }
    return trans
  })
}

/**
 * Convert edited 2D CanonicalSegment[] back into backend `segments_hint` payloads
 * so releasing a 2D handle triggers fast incremental 3D re-optimization.
 */
export function canonicalToSegmentsHint(canonical: CanonicalSegment[]): SegmentHintPayload[] {
  return canonical.map((seg) => {
    const sampled = sampleCanonicalSegment(seg)
    const pts = sampled.length >= 2 ? sampled : seg.rawSubStroke
    const hint: SegmentHintPayload = {
      kind: seg.position,
      proxy_node_id: seg.position === 'Transition' ? null : (seg.proxyNodeId ?? null),
      sub_stroke_2d: pts.map((p) => [p.x, p.y] as [number, number]),
    }
    if (seg.position === 'Orbit' || seg.position === 'Spiral') {
      hint.turns_hint = seg.turns
      hint.sigma_hint = seg.clockwise ? -1 : 1
      hint.radius_2d_hint = seg.rx
      if (seg.position === 'Spiral') hint.rise_2d_hint = seg.rise
    }
    return hint
  })
}
