import { describe, expect, it } from 'vitest'
import { clampPoint, dist, smoothStroke } from './smooth'
import type { Point2D } from './types'

function line(from: Point2D, to: Point2D, count: number): Point2D[] {
  return Array.from({ length: count }, (_, index) => ({
    x: from.x + ((to.x - from.x) * index) / (count - 1),
    y: from.y + ((to.y - from.y) * index) / (count - 1),
  }))
}

describe('smooth stroke', () => {
  it('clamps every sample into the image', () => {
    expect(clampPoint({ x: -0.2, y: 1.4 })).toEqual({ x: 0, y: 1 })
    const smoothed = smoothStroke([
      { x: -0.4, y: 0.2 },
      { x: 0.2, y: 1.6 },
      { x: 0.6, y: -0.3 },
      { x: 1.3, y: 0.5 },
    ])
    for (const point of smoothed) {
      expect(point.x).toBeGreaterThanOrEqual(0)
      expect(point.x).toBeLessThanOrEqual(1)
      expect(point.y).toBeGreaterThanOrEqual(0)
      expect(point.y).toBeLessThanOrEqual(1)
    }
  })

  it('keeps the ends and flattens hand jitter', () => {
    const noisy: Point2D[] = []
    for (let index = 0; index <= 40; index++) {
      noisy.push({ x: 0.1 + index * 0.02, y: 0.5 + (index % 2 === 0 ? 0.018 : -0.018) })
    }
    const smoothed = smoothStroke(noisy)
    expect(smoothed[0].x).toBeCloseTo(0.1, 2)
    expect(smoothed[0].y).toBeCloseTo(0.5, 1)
    expect(smoothed[smoothed.length - 1].x).toBeCloseTo(0.9, 2)
    const drift = smoothed.reduce((sum, point) => sum + Math.abs(point.y - 0.5), 0) / smoothed.length
    expect(drift).toBeLessThan(0.006)
  })

  it('keeps a corner instead of cutting across it', () => {
    const corner = { x: 0.7, y: 0.3 }
    const points = [...line({ x: 0.1, y: 0.3 }, corner, 24), ...line(corner, { x: 0.7, y: 0.85 }, 24).slice(1)]
    const smoothed = smoothStroke(points)
    const nearest = Math.min(...smoothed.map((point) => dist(point, corner)))
    expect(nearest).toBeLessThan(0.04)
    expect(smoothed[0].x).toBeCloseTo(0.1, 2)
    expect(smoothed[smoothed.length - 1].y).toBeCloseTo(0.85, 2)
  })
})
