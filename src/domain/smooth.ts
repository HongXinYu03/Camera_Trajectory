import type { Point2D } from './types'

export function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

export function clampPoint(point: Point2D): Point2D {
  return { x: clamp01(point.x), y: clamp01(point.y) }
}

export function dist(a: Point2D, b: Point2D): number {
  const dx = a.x - b.x
  const dy = a.y - b.y
  return Math.hypot(dx, dy)
}

export function pathLength(points: Point2D[]): number {
  let length = 0
  for (let i = 1; i < points.length; i++) length += dist(points[i - 1], points[i])
  return length
}

export function dedupe(points: Point2D[], min = 0.0015): Point2D[] {
  if (points.length === 0) return []
  const out = [points[0]]
  for (let i = 1; i < points.length; i++) {
    if (dist(out[out.length - 1], points[i]) >= min) out.push(points[i])
  }
  return out
}

export function resample(points: Point2D[], spacing = 0.008): Point2D[] {
  if (points.length < 2) return points.map(clampPoint)
  const total = pathLength(points)
  if (total < spacing) return [clampPoint(points[0]), clampPoint(points[points.length - 1])]
  const steps = Math.max(1, Math.round(total / spacing))
  const out: Point2D[] = [clampPoint(points[0])]
  let cursor = 0
  let traveled = 0
  for (let step = 1; step < steps; step++) {
    const target = (total * step) / steps
    while (cursor < points.length - 1 && traveled + dist(points[cursor], points[cursor + 1]) < target) {
      traveled += dist(points[cursor], points[cursor + 1])
      cursor++
    }
    const a = points[cursor]
    const b = points[Math.min(cursor + 1, points.length - 1)]
    const span = dist(a, b)
    const t = span === 0 ? 0 : (target - traveled) / span
    out.push(clampPoint({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }))
  }
  out.push(clampPoint(points[points.length - 1]))
  return out
}

function relax(points: Point2D[]): Point2D[] {
  const next = [points[0]]
  for (let i = 1; i < points.length - 1; i++) {
    next.push(
      clampPoint({
        x: points[i - 1].x * 0.25 + points[i].x * 0.5 + points[i + 1].x * 0.25,
        y: points[i - 1].y * 0.25 + points[i].y * 0.5 + points[i + 1].y * 0.25,
      }),
    )
  }
  next.push(points[points.length - 1])
  return next
}

export function smoothStroke(points: Point2D[]): Point2D[] {
  const cleaned = dedupe(points.map(clampPoint))
  if (cleaned.length < 3) return cleaned
  let curve = resample(cleaned, 0.008)
  for (let pass = 0; pass < 8; pass++) curve = relax(curve)
  return resample(curve, 0.008)
}
