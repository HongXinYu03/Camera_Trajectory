import { sampleSpline } from './bezier'
import { clamp01, clampPoint } from './smooth'
import type { CanonicalOrbit, CanonicalSegment, IntentSegment, OrientationType, Point2D, PositionType } from './types'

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
  return clampPoint({
    x: seg.center.x + Math.cos(angle) * seg.rx,
    y: seg.center.y + Math.sin(angle) * seg.ry - t * seg.rise,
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
    const pt = clampPoint({
      x: seg.center.x + Math.cos(angle) * seg.rx,
      y: seg.center.y + Math.sin(angle) * seg.ry - t * seg.rise,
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
    case 'Path Follow':
      return {
        start: seg.anchors[0] ?? { x: 0.5, y: 0.5 },
        end: seg.anchors[seg.anchors.length - 1] ?? { x: 0.5, y: 0.5 },
      }
  }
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
      return which === 'start' ? { ...seg, start: pt } : { ...seg, end: pt }
    case 'Weave':
      return which === 'start' ? { ...seg, start: pt } : { ...seg, end: pt }
    case 'Path Follow': {
      const anchors = seg.anchors.map((a) => ({ ...a }))
      if (anchors.length === 0) return seg
      if (which === 'start') anchors[0] = pt
      else anchors[anchors.length - 1] = pt
      return { ...seg, anchors }
    }
    case 'Orbit': {
      const cur = segmentEndpoints(seg)[which]
      const dx = pt.x - cur.x
      const dy = pt.y - cur.y
      const nextCenter = { x: clamp01(seg.center.x + dx), y: clamp01(seg.center.y + dy) }
      return {
        ...seg,
        center: nextCenter,
        targetAnchor: seg.targetAnchor
          ? { x: clamp01(seg.targetAnchor.x + dx), y: clamp01(seg.targetAnchor.y + dy) }
          : nextCenter,
      }
    }
  }
}

export function syncAdjacentJunctions(segments: CanonicalSegment[], changedIndex: number): CanonicalSegment[] {
  const next = [...segments]
  if (!next[changedIndex]) return next

  // Propagate backward from changedIndex so every seg[i].end === seg[i+1].start
  for (let i = changedIndex - 1; i >= 0; i--) {
    const targetEnd = segmentEndpoints(next[i + 1]).start
    const curEnd = segmentEndpoints(next[i]).end
    if (Math.hypot(curEnd.x - targetEnd.x, curEnd.y - targetEnd.y) > 1e-5) {
      next[i] = moveSegmentEndpoint(next[i], 'end', targetEnd)
    }
  }

  // Propagate forward from changedIndex so every seg[i].start === seg[i-1].end
  for (let i = changedIndex + 1; i < next.length; i++) {
    const targetStart = segmentEndpoints(next[i - 1]).end
    const curStart = segmentEndpoints(next[i]).start
    if (Math.hypot(curStart.x - targetStart.x, curStart.y - targetStart.y) > 1e-5) {
      next[i] = moveSegmentEndpoint(next[i], 'start', targetStart)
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
        return { ...seg, targetAnchor, rawSubStroke, anchors: seg.anchors.map((p) => ({ ...p })) }
    }
  })
}
