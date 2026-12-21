import { defaultOrientation, LEGAL_ORIENTATIONS, moveSegmentEndpoint, segmentEndpoints } from './canonical'
import { clamp01, clampPoint, dist, pathLength, resample } from './smooth'
import type {
  CanonicalDolly,
  CanonicalFollow,
  CanonicalOrbit,
  CanonicalPedestal,
  CanonicalSegment,
  CanonicalTruck,
  CanonicalWeave,
  IntentSegment,
  Point2D,
  PositionType,
} from './types'

export interface ImageField {
  width: number
  height: number
  rgb: Uint8ClampedArray
  grad: Float32Array
}

export async function extractImageField(blob: Blob, maxSide = 280): Promise<ImageField | null> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null
  try {
    const bitmap = await createImageBitmap(blob)
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
    const width = Math.max(16, Math.round(bitmap.width * scale))
    const height = Math.max(16, Math.round(bitmap.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      bitmap.close()
      return null
    }
    ctx.drawImage(bitmap, 0, 0, width, height)
    bitmap.close()
    const data = ctx.getImageData(0, 0, width, height).data
    const lum = new Float32Array(width * height)
    for (let i = 0; i < width * height; i++) {
      lum[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]
    }
    const grad = new Float32Array(width * height)
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const idx = y * width + x
        const gx =
          -lum[idx - width - 1] +
          lum[idx - width + 1] -
          2 * lum[idx - 1] +
          2 * lum[idx + 1] -
          lum[idx + width - 1] +
          lum[idx + width + 1]
        const gy =
          -lum[idx - width - 1] -
          2 * lum[idx - width] -
          lum[idx - width + 1] +
          lum[idx + width - 1] +
          2 * lum[idx + width] +
          lum[idx + width + 1]
        grad[idx] = Math.hypot(gx, gy) / 1020
      }
    }
    return { width, height, rgb: data, grad }
  } catch {
    return null
  }
}

function sampleFieldAt(field: ImageField, p: Point2D): { r: number; g: number; b: number; grad: number } {
  const x = Math.min(field.width - 1, Math.max(0, Math.round(p.x * (field.width - 1))))
  const y = Math.min(field.height - 1, Math.max(0, Math.round(p.y * (field.height - 1))))
  const idx = y * field.width + x
  return {
    r: field.rgb[idx * 4],
    g: field.rgb[idx * 4 + 1],
    b: field.rgb[idx * 4 + 2],
    grad: field.grad[idx],
  }
}

/**
 * Pure-frontend image-guided corridor snapping for `Follow` strokes.
 * Searches within a narrow normal corridor around the user's stroke to align
 * with coherent path centers (roads/corridors) or crisp edges, then simplifies
 * to 3-5 clean editable anchors.
 */
export function snapFollowToImage(subStroke: Point2D[], field: ImageField | null): Point2D[] {
  const dense = resample(subStroke, 0.025)
  if (dense.length < 3) return dense.map(clampPoint)

  let snapped = dense.map(clampPoint)
  if (field) {
    // Estimate target color along user's stroke core (median RGB)
    const rs: number[] = []
    const gs: number[] = []
    const bs: number[] = []
    let avgGrad = 0
    for (const p of snapped) {
      const s = sampleFieldAt(field, p)
      rs.push(s.r)
      gs.push(s.g)
      bs.push(s.b)
      avgGrad += s.grad
    }
    rs.sort((a, b) => a - b)
    gs.sort((a, b) => a - b)
    bs.sort((a, b) => a - b)
    const mid = Math.floor(rs.length / 2)
    const refR = rs[mid]
    const refG = gs[mid]
    const refB = bs[mid]
    avgGrad /= snapped.length
    const isEdgeFollow = avgGrad > 0.18

    const corridor = 0.045
    const samples = 11

    // 2 passes of active-contour snapping + medial centering + smoothing
    for (let pass = 0; pass < 2; pass++) {
      const next = [snapped[0]]
      for (let i = 1; i < snapped.length - 1; i++) {
        const prev = snapped[i - 1]
        const cur = snapped[i]
        const after = snapped[i + 1]
        const tx = after.x - prev.x
        const ty = after.y - prev.y
        const len = Math.hypot(tx, ty) || 1
        const nx = -ty / len
        const ny = tx / len

        if (isEdgeFollow) {
          let best = cur
          let bestScore = Infinity
          for (let k = -samples; k <= samples; k++) {
            const offset = (k / samples) * corridor
            const cand = clampPoint({ x: cur.x + nx * offset, y: cur.y + ny * offset })
            const f = sampleFieldAt(field, cand)
            const offsetPenalty = (offset / corridor) ** 2 * 0.28
            const smoothPenalty = dist(cand, { x: (prev.x + after.x) / 2, y: (prev.y + after.y) / 2 }) * 1.2
            const score = -f.grad * 0.9 + offsetPenalty + smoothPenalty
            if (score < bestScore) {
              bestScore = score
              best = cand
            }
          }
          next.push(best)
        } else {
          // Find contiguous matching-color band along the normal and snap toward its center
          const flags: boolean[] = []
          for (let k = -samples; k <= samples; k++) {
            const offset = (k / samples) * corridor
            const cand = clampPoint({ x: cur.x + nx * offset, y: cur.y + ny * offset })
            const f = sampleFieldAt(field, cand)
            const colorDiff = Math.hypot(f.r - refR, f.g - refG, f.b - refB) / 442
            flags.push(colorDiff < 0.18 && f.grad < 0.35)
          }
          let bestCenterOffset = 0
          let bestDistToZero = Infinity
          let runStart = -1
          for (let idx = 0; idx <= flags.length; idx++) {
            if (idx < flags.length && flags[idx]) {
              if (runStart < 0) runStart = idx
            } else if (runStart >= 0) {
              const runEnd = idx - 1
              const centerIdx = (runStart + runEnd) / 2
              const centerK = centerIdx - samples
              if (Math.abs(centerK) < bestDistToZero) {
                bestDistToZero = Math.abs(centerK)
                bestCenterOffset = (centerK / samples) * corridor
              }
              runStart = -1
            }
          }
          const target = clampPoint({ x: cur.x + nx * bestCenterOffset, y: cur.y + ny * bestCenterOffset })
          const midSmooth = { x: (prev.x + after.x) / 2, y: (prev.y + after.y) / 2 }
          next.push(
            clampPoint({
              x: target.x * 0.72 + midSmooth.x * 0.28,
              y: target.y * 0.72 + midSmooth.y * 0.28,
            }),
          )
        }
      }
      next.push(snapped[snapped.length - 1])
      snapped = next
    }
  }

  // Simplify to 3-5 clean editable anchors based on arc length and curvature
  const totalLen = pathLength(snapped)
  const anchorCount = Math.min(5, Math.max(3, Math.round(totalLen / 0.16) + 1))
  const anchors: Point2D[] = []
  for (let i = 0; i < anchorCount; i++) {
    const idx = Math.round((i / (anchorCount - 1)) * (snapped.length - 1))
    anchors.push(clampPoint(snapped[idx]))
  }
  return anchors
}

function subStrokeFeatures(points: Point2D[]) {
  const start = points[0]
  const end = points[points.length - 1]
  const dx = end.x - start.x
  const dy = end.y - start.y
  const chord = Math.hypot(dx, dy)
  const arc = pathLength(points)
  let totalTurn = 0
  let signedTurn = 0
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity

  for (const p of points) {
    if (p.x < minX) minX = p.x
    if (p.x > maxX) maxX = p.x
    if (p.y < minY) minY = p.y
    if (p.y > maxY) maxY = p.y
  }
  for (let i = 1; i < points.length - 1; i++) {
    const v1x = points[i].x - points[i - 1].x
    const v1y = points[i].y - points[i - 1].y
    const v2x = points[i + 1].x - points[i].x
    const v2y = points[i + 1].y - points[i].y
    const l1 = Math.hypot(v1x, v1y)
    const l2 = Math.hypot(v2x, v2y)
    if (l1 < 1e-5 || l2 < 1e-5) continue
    const cross = (v1x * v2y - v1y * v2x) / (l1 * l2)
    const dot = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (l1 * l2)))
    const angle = Math.atan2(cross, dot)
    totalTurn += Math.abs(angle)
    signedTurn += angle
  }
  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2
  const straightness = arc > 1e-5 ? chord / arc : 1
  return { start, end, dx, dy, chord, arc, totalTurn, signedTurn, cx, cy, w: maxX - minX, h: maxY - minY, straightness }
}

function matchCost(points: Point2D[], intent: IntentSegment): number {
  const f = subStrokeFeatures(points)
  if (f.arc < 0.02) return 5

  switch (intent.position) {
    case 'Truck': {
      const horizPenalty = Math.abs(f.dy) / (Math.abs(f.dx) + 0.03)
      return (1 - f.straightness) * 3.2 + horizPenalty * 1.4
    }
    case 'Pedestal': {
      const vertPenalty = Math.abs(f.dx) / (Math.abs(f.dy) + 0.03)
      return (1 - f.straightness) * 3.2 + vertPenalty * 1.4
    }
    case 'Dolly': {
      let anchorCost = 0
      if (intent.targetAnchor) {
        const dStart = dist(f.start, intent.targetAnchor)
        const dEnd = dist(f.end, intent.targetAnchor)
        anchorCost = Math.min(dStart, dEnd) * 1.2
      }
      return (1 - f.straightness) * 2.4 + anchorCost
    }
    case 'Orbit': {
      const loopBonus = Math.max(0, 2.6 - Math.abs(f.signedTurn)) * 0.9
      const compactPenalty = f.straightness * 2.2
      const anchorPenalty = intent.targetAnchor ? dist({ x: f.cx, y: f.cy }, intent.targetAnchor) * 4.5 : 0
      return loopBonus + compactPenalty + anchorPenalty
    }
    case 'Weave': {
      const turnDiff = Math.abs(f.totalTurn - Math.abs(f.signedTurn))
      const sReward = Math.max(0, 1.5 - turnDiff) * 0.8
      return sReward + f.straightness * 1.1
    }
    case 'Path Follow':
      return 0.65 + Math.max(0, f.totalTurn - 4.0) * 0.35
  }
}

/**
 * Partition the user's freehand stroke into N sub-strokes aligned with the N high-level VLM intents
 * using 1D dynamic programming over geometric priors + targetAnchor proximity.
 */
export function partitionStrokeForIntents(stroke: Point2D[], intents: IntentSegment[]): Point2D[][] {
  if (intents.length <= 1) return [stroke]
  const n = Math.min(48, Math.max(intents.length * 4, 24))
  const pts = resample(stroke, Math.max(0.004, pathLength(stroke) / n))
  const m = pts.length
  const kCount = intents.length
  const minSpan = Math.max(2, Math.floor((m - 1) / (kCount * 3)))

  const INF = 1e9
  const dp: number[][] = Array.from({ length: kCount + 1 }, () => Array(m).fill(INF))
  const prev: number[][] = Array.from({ length: kCount + 1 }, () => Array(m).fill(-1))
  dp[0][0] = 0

  for (let k = 1; k <= kCount; k++) {
    const intent = intents[k - 1]
    for (let end = k * minSpan; end < m; end++) {
      if (k === kCount && end !== m - 1) continue
      const maxStart = end - minSpan
      const minStart = k === 1 ? 0 : (k - 1) * minSpan
      for (let start = minStart; start <= maxStart; start++) {
        if (k === 1 && start !== 0) continue
        if (dp[k - 1][start] >= INF) continue
        const cost = dp[k - 1][start] + matchCost(pts.slice(start, end + 1), intent)
        if (cost < dp[k][end]) {
          dp[k][end] = cost
          prev[k][end] = start
        }
      }
    }
  }

  // Reconstruct splits (fallback to uniform split if DP failed)
  const splits: number[] = Array(kCount + 1).fill(0)
  splits[kCount] = m - 1
  let cur = m - 1
  let ok = true
  for (let k = kCount; k >= 1; k--) {
    const p = prev[k][cur]
    if (p < 0) {
      ok = false
      break
    }
    splits[k - 1] = p
    cur = p
  }
  if (!ok) {
    for (let k = 0; k <= kCount; k++) splits[k] = Math.round((k / kCount) * (m - 1))
  }

  const out: Point2D[][] = []
  for (let k = 0; k < kCount; k++) {
    out.push(pts.slice(splits[k], splits[k + 1] + 1))
  }
  return out
}

export function fitCanonicalSegment(
  subStroke: Point2D[],
  intent: IntentSegment,
  id: string,
  field: ImageField | null = null,
): CanonicalSegment {
  const safeStroke = subStroke.length >= 2 ? subStroke.map(clampPoint) : [
    { x: 0.25, y: 0.5 },
    { x: 0.75, y: 0.5 },
  ]
  const f = subStrokeFeatures(safeStroke)
  const allowed = LEGAL_ORIENTATIONS[intent.position]
  const orientation = allowed.includes(intent.orientation) ? intent.orientation : defaultOrientation(intent.position)
  const base = {
    id,
    orientation,
    targetSubject: intent.targetSubject,
    targetAnchor: intent.targetAnchor ? clampPoint(intent.targetAnchor) : undefined,
    rawSubStroke: safeStroke,
  }

  switch (intent.position) {
    case 'Truck': {
      const y = clamp01(safeStroke.reduce((sum, p) => sum + p.y, 0) / safeStroke.length)
      const x1 = f.start.x
      let x2 = f.end.x
      if (Math.abs(x2 - x1) < 0.06) x2 = clamp01(x1 + (x1 < 0.5 ? 0.2 : -0.2))
      return { ...base, position: 'Truck', start: { x: x1, y }, end: { x: x2, y } } as CanonicalTruck
    }
    case 'Pedestal': {
      const x = clamp01(safeStroke.reduce((sum, p) => sum + p.x, 0) / safeStroke.length)
      const y1 = f.start.y
      let y2 = f.end.y
      if (Math.abs(y2 - y1) < 0.06) y2 = clamp01(y1 + (y1 > 0.5 ? -0.2 : 0.2))
      return { ...base, position: 'Pedestal', start: { x, y: y1 }, end: { x, y: y2 } } as CanonicalPedestal
    }
    case 'Dolly': {
      return { ...base, position: 'Dolly', start: f.start, end: f.end } as CanonicalDolly
    }
    case 'Orbit': {
      const center = intent.targetAnchor
        ? clampPoint({ x: f.cx * 0.45 + intent.targetAnchor.x * 0.55, y: f.cy * 0.45 + intent.targetAnchor.y * 0.55 })
        : clampPoint({ x: f.cx, y: f.cy })
      const rx = Math.max(0.05, Math.min(0.32, f.w * 0.52 || 0.12))
      const rawRy = Math.max(0.025, Math.min(0.18, f.h * 0.42 || rx * 0.36))
      const ry = Math.min(rawRy, rx * 0.65)
      const startAngle = Math.atan2((f.start.y - center.y) / (ry || 0.05), (f.start.x - center.x) / (rx || 0.05))
      const rawTurns = Math.abs(f.signedTurn) / (Math.PI * 2)
      const turns = Math.max(0.5, Math.min(3.5, Math.round(Math.max(0.75, rawTurns) * 4) / 4))
      const rise = Math.max(0, Math.min(0.28, (f.start.y - f.end.y) * 0.65))
      const clockwise = f.signedTurn >= 0
      return {
        ...base,
        position: 'Orbit',
        orientation: 'Aim',
        center,
        rx,
        ry,
        startAngle,
        turns,
        rise,
        clockwise,
        targetAnchor: base.targetAnchor ?? { ...center },
      } as CanonicalOrbit
    }
    case 'Weave': {
      const start = f.start
      const end = f.end
      const dx = end.x - start.x
      const dy = end.y - start.y
      const len = Math.hypot(dx, dy) || 0.2
      const nx = -dy / len
      const ny = dx / len
      // Estimate amplitude from max perpendicular deviation
      let maxDev = 0
      let firstSign = 1
      for (let i = 1; i < safeStroke.length - 1; i++) {
        const px = safeStroke[i].x - start.x
        const py = safeStroke[i].y - start.y
        const proj = (px * nx + py * ny)
        if (Math.abs(proj) > maxDev) {
          maxDev = Math.abs(proj)
          if (i < safeStroke.length / 2) firstSign = proj >= 0 ? 1 : -1
        }
      }
      const amp = Math.max(0.045, Math.min(0.16, maxDev * 0.9 || 0.07))
      const p1 = clampPoint({
        x: start.x + dx * 0.33 + nx * amp * firstSign,
        y: start.y + dy * 0.33 + ny * amp * firstSign,
      })
      const p2 = clampPoint({
        x: start.x + dx * 0.67 - nx * amp * firstSign,
        y: start.y + dy * 0.67 - ny * amp * firstSign,
      })
      return { ...base, position: 'Weave', start, end, peaks: [p1, p2] } as CanonicalWeave
    }
    case 'Path Follow': {
      const anchors = snapFollowToImage(safeStroke, field)
      return { ...base, position: 'Path Follow', anchors, guideRail: anchors, railRange: [0, 1], railOffset: 0 } as CanonicalFollow
    }
  }
}

export async function regularizeStrokeToCanonical(
  stroke: Point2D[],
  intents: IntentSegment[],
  imageBlob?: Blob | null,
): Promise<CanonicalSegment[]> {
  const needsImage = intents.some((i) => i.position === 'Path Follow')
  const field = needsImage && imageBlob ? await extractImageField(imageBlob) : null
  const parts = partitionStrokeForIntents(stroke, intents)
  const canonical = intents.map((intent, idx) => fitCanonicalSegment(parts[idx] ?? stroke, intent, `seg-${idx + 1}`, field))

  // Smoothly stitch adjacent segment endpoints where appropriate
  for (let i = 0; i < canonical.length - 1; i++) {
    const a = canonical[i]
    const b = canonical[i + 1]
    const endA = segmentEndpoints(a).end
    const startB = segmentEndpoints(b).start
    if (a.position === 'Orbit' && b.position !== 'Orbit') {
      canonical[i + 1] = moveSegmentEndpoint(b, 'start', endA)
    } else if (b.position === 'Orbit' && a.position !== 'Orbit') {
      const moved = moveSegmentEndpoint(a, 'end', startB)
      canonical[i] =
        i === 0 && moved.position === 'Truck'
          ? { ...moved, start: { x: moved.start.x, y: moved.end.y } }
          : moved
    } else if (a.position !== 'Orbit' && b.position !== 'Orbit') {
      const mid = clampPoint({ x: (endA.x + startB.x) / 2, y: (endA.y + startB.y) / 2 })
      canonical[i] = moveSegmentEndpoint(a, 'end', mid)
      canonical[i + 1] = moveSegmentEndpoint(b, 'start', mid)
    }
  }
  return canonical
}

export async function convertCanonicalPosition(
  seg: CanonicalSegment,
  nextPosition: PositionType,
  imageBlob?: Blob | null,
): Promise<CanonicalSegment> {
  if (seg.position === nextPosition) return seg
  const field = nextPosition === 'Path Follow' && imageBlob ? await extractImageField(imageBlob) : null
  const allowed = LEGAL_ORIENTATIONS[nextPosition]
  const nextOri = allowed.includes(seg.orientation) ? seg.orientation : defaultOrientation(nextPosition)
  return fitCanonicalSegment(
    seg.rawSubStroke,
    {
      position: nextPosition,
      orientation: nextOri,
      targetSubject: seg.targetSubject,
      targetAnchor: seg.targetAnchor,
    },
    seg.id,
    field,
  )
}
