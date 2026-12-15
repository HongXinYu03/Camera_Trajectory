import { clampPoint, dist, pathLength, resample } from './smooth'
import type { Point2D } from './types'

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
  return bezier(p1, c1, c2, p2, 8)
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

function distanceToPolyline(point: Point2D, points: Point2D[]): number {
  let best = Infinity
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const len2 = dx * dx + dy * dy
    const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((point.x - a.x) * dx + (point.y - a.y) * dy) / len2))
    best = Math.min(best, dist(point, { x: a.x + dx * t, y: a.y + dy * t }))
  }
  return best
}

function deviation(source: Point2D[], curve: Point2D[]): number {
  let worst = 0
  for (const point of source) worst = Math.max(worst, distanceToPolyline(point, curve))
  return worst
}

export function fitBezier(dense: Point2D[]): FittedStroke {
  if (dense.length < 2) {
    const knots = dense.map(clampPoint)
    return { knots, curve: knots, spans: [] }
  }
  const total = pathLength(dense)
  let fitted = sampleSpline(resample(dense, total / 4))
  let knots = resample(dense, total / 4)
  for (let edges = 4; edges <= 24; edges += 2) {
    knots = resample(dense, total / edges)
    fitted = sampleSpline(knots)
    if (deviation(dense, fitted.curve) <= 0.01) break
  }
  return { knots, curve: fitted.curve, spans: fitted.spans }
}
