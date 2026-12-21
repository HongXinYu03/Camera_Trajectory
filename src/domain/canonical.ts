import { sampleSpline } from './bezier'
import { clamp01, clampPoint, dist, pathLength } from './smooth'
import type { CanonicalFollow, CanonicalOrbit, CanonicalSegment, IntentSegment, OrientationType, Point2D, PositionType } from './types'

export const POSITION_ORDER: PositionType[] = ['Truck', 'Pedestal', 'Dolly', 'Orbit', 'Weave', 'Path Follow']

export const POSITION_META: Record<PositionType, { label: string; color: string; group: 'linear' | 'radial' | 'organic' }> = {
  Truck: { label: 'Truck', color: '#3B6E8C', group: 'linear' },
  Pedestal: { label: 'Pedestal', color: '#2E868C', group: 'linear' },
  Dolly: { label: 'Dolly', color: '#5B5EA6', group: 'linear' },
  Orbit: { label: 'Orbit', color: '#C46D3B', group: 'radial' },
  Weave: { label: 'Weave', color: '#9E7B2F', group: 'organic' },
  'Path Follow': { label: 'Follow', color: '#3E7C64', group: 'organic' },
}

export const LEGAL_ORIENTATIONS: Record<PositionType, OrientationType[]> = {
  Orbit: ['Aim'],
  Weave: ['Forward', 'Lock', 'Aim'],
  'Path Follow': ['Forward', 'Aim', 'Lock'],
  Dolly: ['Forward', 'Aim', 'Lock'],
  Truck: ['Lock', 'Aim'],
  Pedestal: ['Lock', 'Aim'],
}

export function normalizePosition(raw: unknown): PositionType | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (trimmed === 'Follow' || trimmed === 'Path Follow') return 'Path Follow'
  if (trimmed === 'Truck' || trimmed === 'Pedestal' || trimmed === 'Dolly' || trimmed === 'Orbit' || trimmed === 'Weave') {
    return trimmed
  }
  return null
}

export function defaultOrientation(position: PositionType): OrientationType {
  return LEGAL_ORIENTATIONS[position][0]
}

export function parsePureIntents(body: unknown): IntentSegment[] {
  if (!body || typeof body !== 'object' || !Array.isArray((body as { segments?: unknown }).segments)) {
    throw new Error('Inference returned no intent segments')
  }
  const rawList = (body as { segments: unknown[] }).segments
  if (rawList.length === 0) throw new Error('Inference returned no intent segments')

  return rawList.map((item, index) => {
    if (!item || typeof item !== 'object') throw new Error(`Segment ${index + 1} is unreadable`)
    const row = item as Record<string, unknown>
    const position = normalizePosition(row.position)
    if (!position) throw new Error(`Segment ${index + 1} has an unknown position`)

    const allowed = LEGAL_ORIENTATIONS[position]
    const rawOri = typeof row.orientation === 'string' ? (row.orientation.trim() as OrientationType) : null
    const orientation: OrientationType = rawOri && allowed.includes(rawOri) ? rawOri : allowed[0]

    const intent: IntentSegment = { position, orientation }
    if (typeof row.targetSubject === 'string' && row.targetSubject.trim()) intent.targetSubject = row.targetSubject.trim()
    if (typeof row.objectMorphology === 'string' && row.objectMorphology.trim()) intent.objectMorphology = row.objectMorphology.trim()
    if (typeof row.affordancePrior === 'string' && row.affordancePrior.trim()) intent.affordancePrior = row.affordancePrior.trim()
    if (typeof row.rationale === 'string' && row.rationale.trim()) intent.rationale = row.rationale.trim()

    const anchor = row.targetAnchor
    if (anchor && typeof anchor === 'object') {
      const pt = anchor as { x?: unknown; y?: unknown }
      if (typeof pt.x === 'number' && typeof pt.y === 'number' && Number.isFinite(pt.x) && Number.isFinite(pt.y)) {
        intent.targetAnchor = clampPoint({ x: pt.x, y: pt.y })
      }
    }
    return intent
  })
}

export function orbitPointAt(seg: CanonicalOrbit, t: number): Point2D {
  const dir = seg.clockwise ? 1 : -1
  const angle = seg.startAngle + dir * t * seg.turns * Math.PI * 2
  const heightFactor = seg.descending ? 1 - t : t
  return clampPoint({
    x: seg.center.x + Math.cos(angle) * seg.rx,
    y: seg.center.y + Math.sin(angle) * seg.ry - heightFactor * seg.rise,
  })
}

export function sampleOrbitSplit(seg: CanonicalOrbit): { front: Point2D[][]; back: Point2D[][]; all: Point2D[] } {
  const steps = Math.max(48, Math.round(seg.turns * 48))
  const dir = seg.clockwise ? 1 : -1
  const totalAngle = seg.turns * Math.PI * 2
  const front: Point2D[][] = []
  const back: Point2D[][] = []
  const all: Point2D[] = []
  let curFront: Point2D[] = []
  let curBack: Point2D[] = []

  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const angle = seg.startAngle + dir * t * totalAngle
    const heightFactor = seg.descending ? 1 - t : t
    const pt = clampPoint({
      x: seg.center.x + Math.cos(angle) * seg.rx,
      y: seg.center.y + Math.sin(angle) * seg.ry - heightFactor * seg.rise,
    })
    all.push(pt)
    const isFront = Math.sin(angle) >= 0
    if (isFront) {
      if (curBack.length > 0) {
        curBack.push(pt)
        back.push(curBack)
        curBack = []
      }
      curFront.push(pt)
    } else {
      if (curFront.length > 0) {
        curFront.push(pt)
        front.push(curFront)
        curFront = []
      }
      curBack.push(pt)
    }
  }
  if (curFront.length > 1) front.push(curFront)
  if (curBack.length > 1) back.push(curBack)
  return { front, back, all }
}

export function sampleFollowRail(seg: CanonicalFollow): Point2D[] {
  const base = seg.guideRail && seg.guideRail.length >= 2 ? seg.guideRail : seg.anchors
  if (base.length < 2) return base
  return sampleSpline(base).curve
}

export function sampleFollowActiveRail(seg: CanonicalFollow): Point2D[] {
  const rail = sampleFollowRail(seg)
  const [t0, t1] = seg.railRange ?? [0, 1]
  return slicePolylineByArcT(rail, t0, t1, 0)
}

function slicePolylineByArcT(points: Point2D[], tStart: number, tEnd: number, offset = 0): Point2D[] {
  if (points.length < 2) return points
  const total = pathLength(points)
  if (total < 1e-6) return points
  const s0 = clamp01(Math.min(tStart, tEnd)) * total
  const s1 = clamp01(Math.max(tStart, tEnd)) * total
  const cum: number[] = [0]
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + dist(points[i - 1], points[i]))

  const atArc = (target: number): Point2D => {
    for (let i = 1; i < cum.length; i++) {
      if (cum[i] >= target || i === cum.length - 1) {
        const span = cum[i] - cum[i - 1]
        const u = span < 1e-6 ? 0 : (target - cum[i - 1]) / span
        return clampPoint({
          x: points[i - 1].x + (points[i].x - points[i - 1].x) * u,
          y: points[i - 1].y + (points[i].y - points[i - 1].y) * u,
        })
      }
    }
    return points[points.length - 1]
  }

  const out: Point2D[] = [atArc(s0)]
  for (let i = 1; i < points.length - 1; i++) {
    if (cum[i] > s0 + 1e-5 && cum[i] < s1 - 1e-5) out.push(points[i])
  }
  out.push(atArc(s1))

  if (Math.abs(offset) < 1e-5 || out.length < 2) return out
  return out.map((pt, idx) => {
    const prev = out[Math.max(0, idx - 1)]
    const next = out[Math.min(out.length - 1, idx + 1)]
    const dx = next.x - prev.x
    const dy = next.y - prev.y
    const len = Math.hypot(dx, dy) || 1
    return clampPoint({ x: pt.x + (-dy / len) * offset, y: pt.y + (dx / len) * offset })
  })
}

export function projectPointToRailT(railPoints: Point2D[], target: Point2D): { t: number; signedOffset: number } {
  if (railPoints.length < 2) return { t: 0, signedOffset: 0 }
  const total = pathLength(railPoints)
  if (total < 1e-6) return { t: 0, signedOffset: 0 }
  let cum = 0
  let bestDist = Infinity
  let bestArc = 0
  let bestSigned = 0

  for (let i = 1; i < railPoints.length; i++) {
    const a = railPoints[i - 1]
    const b = railPoints[i]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const segLen = Math.hypot(dx, dy)
    if (segLen < 1e-6) continue
    const u = Math.max(0, Math.min(1, ((target.x - a.x) * dx + (target.y - a.y) * dy) / (segLen * segLen)))
    const px = a.x + dx * u
    const py = a.y + dy * u
    const d = Math.hypot(target.x - px, target.y - py)
    if (d < bestDist) {
      bestDist = d
      bestArc = cum + segLen * u
      const nx = -dy / segLen
      const ny = dx / segLen
      bestSigned = (target.x - px) * nx + (target.y - py) * ny
    }
    cum += segLen
  }
  return { t: clamp01(bestArc / total), signedOffset: bestSigned }
}

export function sampleCanonicalSegment(seg: CanonicalSegment): Point2D[] {
  switch (seg.position) {
    case 'Truck':
    case 'Pedestal':
    case 'Dolly':
      return [seg.start, seg.end]
    case 'Orbit':
      return sampleOrbitSplit(seg).all
    case 'Weave': {
      const knots = [seg.start, seg.peaks[0], seg.peaks[1], seg.end]
      return sampleSpline(knots).curve
    }
    case 'Path Follow': {
      if (seg.guideRail && seg.guideRail.length >= 2) {
        const rail = sampleFollowRail(seg)
        const [t0, t1] = seg.railRange ?? [0, 1]
        return slicePolylineByArcT(rail, t0, t1, seg.railOffset ?? 0)
      }
      if (seg.anchors.length < 2) return seg.anchors
      return sampleSpline(seg.anchors).curve
    }
  }
}

export function segmentEndpoints(seg: CanonicalSegment): { start: Point2D; end: Point2D } {
  switch (seg.position) {
    case 'Truck':
    case 'Pedestal':
    case 'Dolly':
    case 'Weave':
      return { start: seg.start, end: seg.end }
    case 'Orbit':
      return { start: orbitPointAt(seg, 0), end: orbitPointAt(seg, 1) }
    case 'Path Follow': {
      if (seg.guideRail && seg.guideRail.length >= 2) {
        const pts = sampleCanonicalSegment(seg)
        return {
          start: pts[0] ?? { x: 0.5, y: 0.5 },
          end: pts[pts.length - 1] ?? { x: 0.5, y: 0.5 },
        }
      }
      return {
        start: seg.anchors[0] ?? { x: 0.5, y: 0.5 },
        end: seg.anchors[seg.anchors.length - 1] ?? { x: 0.5, y: 0.5 },
      }
    }
  }
}

export function slideOrbitEndpoint(seg: CanonicalOrbit, which: 'start' | 'end', target: Point2D): CanonicalOrbit {
  const pt = clampPoint(target)
  const dir = seg.clockwise ? 1 : -1

  if (seg.rise > 0.015 && !seg.descending) {
    const pitch = seg.rise / Math.max(0.25, seg.turns)
    if (which === 'start') {
      const topY = seg.center.y - seg.rise
      const endAngle = seg.startAngle + dir * seg.turns * Math.PI * 2
      const nextBaseY = clamp01(Math.max(topY + 0.015, Math.min(0.96, pt.y)))
      const nextRise = Math.max(0.015, nextBaseY - topY)
      const nextTurns = Math.max(0.25, Math.min(5.0, nextRise / pitch))
      const nextStartAngle = endAngle - dir * nextTurns * Math.PI * 2
      return {
        ...seg,
        center: { x: seg.center.x, y: nextBaseY },
        rise: nextRise,
        turns: nextTurns,
        startAngle: nextStartAngle,
      }
    }
    const baseY = seg.center.y
    const nextTopY = clamp01(Math.min(baseY - 0.015, Math.max(0.04, pt.y)))
    const nextRise = Math.max(0.015, baseY - nextTopY)
    const nextTurns = Math.max(0.25, Math.min(5.0, nextRise / pitch))
    return { ...seg, rise: nextRise, turns: nextTurns }
  }

  // Flat Orbit (e.g., pushcart): keep center locked on subject, slide entry/exit angle around ellipse
  const angle = Math.atan2(
    (pt.y - seg.center.y) / Math.max(0.005, seg.ry),
    (pt.x - seg.center.x) / Math.max(0.005, seg.rx),
  )
  if (which === 'start') {
    return { ...seg, startAngle: angle }
  }
  // Keep startAngle (S) fixed; adjust turns smoothly so endAngle lands on `angle`
  const curEnd = seg.startAngle + dir * seg.turns * Math.PI * 2
  let diff = angle - curEnd
  while (diff > Math.PI) diff -= Math.PI * 2
  while (diff < -Math.PI) diff += Math.PI * 2
  const nextTurns = Math.max(0.25, Math.min(5.0, seg.turns + (dir * diff) / (Math.PI * 2)))
  return { ...seg, turns: nextTurns }
}

export function moveSegmentEndpoint(seg: CanonicalSegment, which: 'start' | 'end', target: Point2D): CanonicalSegment {
  const pt = clampPoint(target)
  switch (seg.position) {
    case 'Truck': {
      const y = pt.y
      return which === 'start'
        ? { ...seg, start: { x: pt.x, y }, end: { x: seg.end.x, y } }
        : { ...seg, start: { x: seg.start.x, y }, end: { x: pt.x, y } }
    }
    case 'Pedestal': {
      const x = pt.x
      return which === 'start'
        ? { ...seg, start: { x, y: pt.y }, end: { x, y: seg.end.y } }
        : { ...seg, start: { x, y: seg.start.y }, end: { x, y: pt.y } }
    }
    case 'Dolly':
    case 'Weave':
      return which === 'start' ? { ...seg, start: pt } : { ...seg, end: pt }
    case 'Path Follow': {
      if (seg.guideRail && seg.guideRail.length >= 2) {
        const rail = sampleFollowRail(seg)
        const { t } = projectPointToRailT(rail, pt)
        const [t0, t1] = seg.railRange ?? [0, 1]
        const nextRange: [number, number] =
          which === 'start' ? [Math.min(t, t1 - 0.05), t1] : [t0, Math.max(t, t0 + 0.05)]
        return { ...seg, railRange: nextRange }
      }
      const anchors = seg.anchors.map((a) => ({ ...a }))
      if (anchors.length === 0) return seg
      if (which === 'start') anchors[0] = pt
      else anchors[anchors.length - 1] = pt
      return { ...seg, anchors }
    }
    case 'Orbit': {
      return slideOrbitEndpoint(seg, which, pt)
    }
  }
}

export function segmentTransitionBridge(a: CanonicalSegment, b: CanonicalSegment): Point2D[] | null {
  const ptsA = sampleCanonicalSegment(a)
  const ptsB = sampleCanonicalSegment(b)
  if (ptsA.length < 2 || ptsB.length < 2) return null
  const p0 = ptsA[ptsA.length - 1]
  const p3 = ptsB[0]
  const gap = dist(p0, p3)
  if (gap <= 0.002) return null

  const prevA = ptsA[Math.max(0, ptsA.length - 3)]
  const nextB = ptsB[Math.min(ptsB.length - 1, 2)]
  const t0x = p0.x - prevA.x
  const t0y = p0.y - prevA.y
  const l0 = Math.hypot(t0x, t0y) || 1
  const t1x = nextB.x - p3.x
  const t1y = nextB.y - p3.y
  const l1 = Math.hypot(t1x, t1y) || 1
  const h = Math.min(0.11, gap * 0.42)

  const c1 = clampPoint({ x: p0.x + (t0x / l0) * h, y: p0.y + (t0y / l0) * h })
  const c2 = clampPoint({ x: p3.x - (t1x / l1) * h, y: p3.y - (t1y / l1) * h })
  const steps = 16
  const out: Point2D[] = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const u = 1 - t
    out.push(
      clampPoint({
        x: u ** 3 * p0.x + 3 * u ** 2 * t * c1.x + 3 * u * t ** 2 * c2.x + t ** 3 * p3.x,
        y: u ** 3 * p0.y + 3 * u ** 2 * t * c1.y + 3 * u * t ** 2 * c2.y + t ** 3 * p3.y,
      }),
    )
  }
  return out
}

function isConstrainedProxy(seg: CanonicalSegment): boolean {
  return seg.position === 'Orbit' || (seg.position === 'Path Follow' && !!seg.guideRail?.length)
}

export function syncAdjacentJunctions(segments: CanonicalSegment[], changedIndex: number): CanonicalSegment[] {
  const next = [...segments]
  if (!next[changedIndex]) return next

  // Pass 1: Propagate backward and forward so constrained proxies (Orbit / Follow rail) slide to meet the change
  for (let i = changedIndex - 1; i >= 0; i--) {
    const targetEnd = segmentEndpoints(next[i + 1]).start
    const curEnd = segmentEndpoints(next[i]).end
    if (Math.hypot(curEnd.x - targetEnd.x, curEnd.y - targetEnd.y) > 1e-5) {
      next[i] = moveSegmentEndpoint(next[i], 'end', targetEnd)
    }
  }
  for (let i = changedIndex + 1; i < next.length; i++) {
    const targetStart = segmentEndpoints(next[i - 1]).end
    const curStart = segmentEndpoints(next[i]).start
    if (Math.hypot(curStart.x - targetStart.x, curStart.y - targetStart.y) > 1e-5) {
      next[i] = moveSegmentEndpoint(next[i], 'start', targetStart)
    }
  }

  // Pass 2: Pin free depth/organic connectors (Dolly / Weave) strictly to both neighbors' endpoints,
  // while preserving Truck (strict horizontal) and Pedestal (strict vertical) semantic invariants.
  for (let i = 0; i < next.length; i++) {
    const seg = next[i]
    if (isConstrainedProxy(seg) || seg.position === 'Truck' || seg.position === 'Pedestal') continue
    if (i > 0) {
      const prevEnd = segmentEndpoints(next[i - 1]).end
      next[i] = moveSegmentEndpoint(next[i], 'start', prevEnd)
    }
    if (i < next.length - 1) {
      const nextStart = segmentEndpoints(next[i + 1]).start
      next[i] = moveSegmentEndpoint(next[i], 'end', nextStart)
    }
  }

  return next
}

export function cloneCanonical(segments: CanonicalSegment[] | null): CanonicalSegment[] | null {
  if (!segments) return null
  return segments.map((seg): CanonicalSegment => {
    const targetAnchor = seg.targetAnchor ? { ...seg.targetAnchor } : undefined
    const rawSubStroke = seg.rawSubStroke.map((p) => ({ ...p }))
    switch (seg.position) {
      case 'Truck':
        return { ...seg, targetAnchor, rawSubStroke, start: { ...seg.start }, end: { ...seg.end } }
      case 'Pedestal':
        return { ...seg, targetAnchor, rawSubStroke, start: { ...seg.start }, end: { ...seg.end } }
      case 'Dolly':
        return { ...seg, targetAnchor, rawSubStroke, start: { ...seg.start }, end: { ...seg.end } }
      case 'Orbit':
        return { ...seg, targetAnchor, rawSubStroke, center: { ...seg.center } }
      case 'Weave':
        return {
          ...seg,
          targetAnchor,
          rawSubStroke,
          start: { ...seg.start },
          end: { ...seg.end },
          peaks: [{ ...seg.peaks[0] }, { ...seg.peaks[1] }],
        }
      case 'Path Follow':
        return {
          ...seg,
          targetAnchor,
          rawSubStroke,
          anchors: seg.anchors.map((p) => ({ ...p })),
          guideRail: seg.guideRail?.map((p) => ({ ...p })),
          railRange: seg.railRange ? [seg.railRange[0], seg.railRange[1]] : undefined,
        }
    }
  })
}
