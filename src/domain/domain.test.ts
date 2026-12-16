import { describe, expect, it } from 'vitest'
import { readSegments } from './infer'
import { fitBezier, samplePen } from './bezier'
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

  it('fits a smooth bezier through the stroke instead of a jagged polyline', () => {
    const dense = Array.from({ length: 81 }, (_, index) => ({
      x: index / 80,
      y: 0.5 + 0.15 * Math.sin((index / 80) * Math.PI * 2),
    }))
    const fitted = fitBezier(dense)
    expect(fitted.spans.length).toBe(fitted.knots.length - 1)
    expect(fitted.curve.length).toBeGreaterThan(fitted.knots.length * 4)
    expect(fitted.knots[0].x).toBeCloseTo(0, 2)
    expect(fitted.knots[fitted.knots.length - 1].x).toBeCloseTo(1, 2)
    let worst = 0
    for (const point of dense) {
      const nearest = Math.min(...fitted.curve.map((sample) => dist(point, sample)))
      worst = Math.max(worst, nearest)
    }
    expect(worst).toBeLessThan(0.015)
  })

  it('uses few knots on a straight line and keeps a small loop', () => {
    const straight = fitBezier(line({ x: 0.05, y: 0.4 }, { x: 0.95, y: 0.4 }, 30))
    expect(straight.knots.length).toBeLessThanOrEqual(3)
    const loop: Point2D[] = []
    for (let index = 0; index <= 16; index++) loop.push({ x: 0.1 + index * 0.01, y: 0.5 })
    for (let index = 0; index <= 28; index++) {
      const angle = (index / 28) * Math.PI * 2
      loop.push({ x: 0.26 + 0.03 * Math.cos(angle), y: 0.5 + 0.03 * Math.sin(angle) })
    }
    for (let index = 1; index <= 16; index++) loop.push({ x: 0.26 + index * 0.01, y: 0.5 })
    const fitted = fitBezier(loop)
    const top = { x: 0.26, y: 0.53 }
    const nearest = Math.min(...fitted.curve.map((point) => dist(point, top)))
    expect(nearest).toBeLessThan(0.008)
    expect(fitted.knots.length).toBeGreaterThan(straight.knots.length)
  })

  it('bends a pen stroke toward the dragged handle', () => {
    const samples = samplePen([
      { point: { x: 0.2, y: 0.5 }, handleIn: { x: 0.1, y: 0.5 }, handleOut: { x: 0.35, y: 0.2 } },
      { point: { x: 0.8, y: 0.5 }, handleIn: { x: 0.65, y: 0.8 }, handleOut: { x: 0.9, y: 0.5 } },
    ])
    expect(samples[0]).toEqual({ x: 0.2, y: 0.5 })
    expect(samples[samples.length - 1].x).toBeCloseTo(0.8, 5)
    expect(Math.max(...samples.map((point) => Math.abs(point.y - 0.5)))).toBeGreaterThan(0.05)
  })

  it('reads Qwen segments that cover the stroke and rejects a broken reply', () => {
    const segments = readSegments(
      {
        segments: [
          { startIndex: 0, endIndex: 1, position: 'Path Follow', orientation: 'Forward' },
          { startIndex: 2, endIndex: 3, position: 'Orbit', orientation: 'Aim', targetAnchor: { x: 0.4, y: 0.5 } },
        ],
      },
      4,
    )
    expect(segments.map((segment) => segment.position)).toEqual(['Path Follow', 'Orbit'])
    expect(() => readSegments({ segments: [{ startIndex: 0, endIndex: 1, position: 'Truck', orientation: 'Forward' }] }, 4)).toThrow(
      /orientation/,
    )
  })
})
