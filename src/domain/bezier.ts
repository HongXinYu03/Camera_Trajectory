import { clampPoint, dist } from './smooth'
import type { PenAnchor, Point2D } from './types'

export interface FittedStroke {
  knots: Point2D[]
  curve: Point2D[]
  spans: Point2D[][]
}

function bezier(p0: Point2D, p1: Point2D, p2: Point2D, p3: Point2D, steps: number): Point2D[] {
  const out: Point2D[] = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const u = 1 - t
    out.push(
      clampPoint({
        x: u ** 3 * p0.x + 3 * u ** 2 * t * p1.x + 3 * u * t ** 2 * p2.x + t ** 3 * p3.x,
        y: u ** 3 * p0.y + 3 * u ** 2 * t * p1.y + 3 * u * t ** 2 * p2.y + t ** 3 * p3.y,
      }),
    )
  }
  return out
}

function spanSamples(knots: Point2D[], index: number): Point2D[] {
  const p0 = knots[index - 1] ?? knots[index]
  const p1 = knots[index]
  const p2 = knots[index + 1]
  const p3 = knots[index + 2] ?? p2
  const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 }
  const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 }
  return bezier(p1, c1, c2, p2, 12)
}

export function mirrorHandle(anchor: Point2D, handle: Point2D): Point2D {
  return clampPoint({ x: anchor.x * 2 - handle.x, y: anchor.y * 2 - handle.y })
}

export function samplePen(anchors: PenAnchor[], preview?: Point2D | null): Point2D[] {
  const points = anchors.map((anchor) => anchor)
  if (preview && points.length) {
    points.push({ point: preview, handleIn: null, handleOut: null })
  }
  if (points.length === 0) return []
  if (points.length === 1) return [points[0].point]
  const out: Point2D[] = []
  for (let index = 0; index < points.length - 1; index++) {
    const from = points[index]
    const to = points[index + 1]
    const samples = bezier(from.point, from.handleOut ?? from.point, to.handleIn ?? to.point, to.point, 16)
    if (out.length === 0) out.push(...samples)
    else out.push(...samples.slice(1))
  }
  return out
}

export function sampleSpline(knots: Point2D[]): { curve: Point2D[]; spans: Point2D[][] } {
  const spans = knots.slice(0, -1).map((_, index) => spanSamples(knots, index))
  const curve: Point2D[] = []
  for (const span of spans) {
    if (curve.length === 0) curve.push(...span)
    else curve.push(...span.slice(1))
  }
  return { curve, spans }
}

function pointToSegment(point: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((point.x - a.x) * dx + (point.y - a.y) * dy) / len2))
  return dist(point, { x: a.x + dx * t, y: a.y + dy * t })
}

function keepKnots(points: Point2D[], start: number, end: number, epsilon: number): number[] {
  let farthest = 0
  let index = start
  for (let i = start + 1; i < end; i++) {
    const gap = pointToSegment(points[i], points[start], points[end])
    if (gap > farthest) {
      farthest = gap
      index = i
    }
  }
  if (farthest <= epsilon || end <= start + 1) return [start, end]
  const left = keepKnots(points, start, index, epsilon)
  const right = keepKnots(points, index, end, epsilon)
  return [...left.slice(0, -1), ...right]
}

export function fitBezier(dense: Point2D[]): FittedStroke {
  if (dense.length < 2) {
    const knots = dense.map(clampPoint)
    return { knots, curve: knots, spans: [] }
  }
  const indexes = keepKnots(dense, 0, dense.length - 1, 0.004)
  const knots = indexes.map((index) => clampPoint(dense[index]))
  const fitted = sampleSpline(knots)
  return { knots, curve: fitted.curve, spans: fitted.spans }
}
