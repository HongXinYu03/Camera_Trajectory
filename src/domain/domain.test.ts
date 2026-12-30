import { describe, expect, it } from 'vitest'
import { parseChatJson, readSegments } from './infer'
import {
  deleteCanonicalSegment,
  inferAppendSegment,
  parsePureIntents,
  sampleCanonicalSegment,
  segmentEndpoints,
  slideOrbitEndpoint,
  splitCanonicalSegment,
  syncAdjacentJunctions,
} from './canonical'
import { getPrototypeById } from '../experiment/prototype'
import { regularizeStrokeToCanonical, snapFollowToImage, type ImageField } from './regularize'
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
    expect(segments.map((segment) => segment.position)).toEqual(['Follow', 'Orbit'])
    expect(() => readSegments({ segments: [{ startIndex: 0, endIndex: 1, position: 'Orbit', orientation: 'Lock' }] }, 4)).toThrow(
      /orientation/,
    )
  })

  it('parses OpenAI-compatible JSON replies and rejects truncated output', () => {
    expect(
      parseChatJson({
        choices: [{ finish_reason: 'stop', message: { content: '```json\n{"strokeOverview":"ok","segments":[]}\n```' } }],
      }),
    ).toEqual({ strokeOverview: 'ok', segments: [] })
    expect(() =>
      parseChatJson({
        choices: [{ finish_reason: 'length', message: { content: '{"strokeOverview":"cut' } }],
      }),
    ).toThrow(/truncated/)
  })

  it('parses pure high-level intents and normalizes legacy motions into 4+1', () => {
    const intents = parsePureIntents({
      strokeOverview: 'Truck then Follow then Spiral',
      segments: [
        { position: 'Truck', orientation: 'Lock' },
        { position: 'Path Follow', orientation: 'Forward' },
        { position: 'Spiral', orientation: 'Aim' },
      ],
    })
    expect(intents.map((i) => i.position)).toEqual(['Transition', 'Follow', 'Spiral'])
  })

  it('regularizes multi-segment Transition -> Orbit strokes into canonical shapes', async () => {
    const transPart = line({ x: 0.1, y: 0.6 }, { x: 0.5, y: 0.58 }, 20)
    const orbitPart: Point2D[] = []
    for (let i = 1; i <= 32; i++) {
      const a = Math.PI + (i / 32) * Math.PI * 2
      orbitPart.push({ x: 0.66 + 0.12 * Math.cos(a), y: 0.58 + 0.06 * Math.sin(a) })
    }
    const combined = [...transPart, ...orbitPart]
    const canonical = await regularizeStrokeToCanonical(combined, [
      { position: 'Transition', orientation: 'Forward' },
      { position: 'Orbit', orientation: 'Aim', targetAnchor: { x: 0.66, y: 0.58 } },
    ])
    expect(canonical).toHaveLength(2)
    expect(canonical[0].position).toBe('Transition')
    expect(canonical[1].position).toBe('Orbit')
    if (canonical[1].position === 'Orbit') {
      expect(canonical[1].turns).toBeGreaterThanOrEqual(0.75)
      expect(canonical[1].rise).toBe(0)
      expect(sampleCanonicalSegment(canonical[1]).length).toBeGreaterThan(20)
    }
  })

  it('snaps a Follow stroke toward a bright horizontal road band in the image field', () => {
    const width = 64
    const height = 64
    const rgb = new Uint8ClampedArray(width * height * 4)
    const grad = new Float32Array(width * height)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x
        const onRoad = Math.abs(y - 32) <= 3
        const val = onRoad ? 220 : 40
        rgb[idx * 4] = val
        rgb[idx * 4 + 1] = val
        rgb[idx * 4 + 2] = val
        rgb[idx * 4 + 3] = 255
        grad[idx] = Math.abs(y - 32) === 3 ? 0.6 : 0.02
      }
    }
    const field: ImageField = { width, height, rgb, grad }
    // User draws slightly below the road center (y = 0.525 instead of 0.5)
    const rough = line({ x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 }, 16).map((p, i) => ({
      x: p.x,
      y: i > 0 && i < 15 ? 0.525 : p.y,
    }))
    const anchors = snapFollowToImage(rough, field)
    expect(anchors.length).toBeGreaterThanOrEqual(3)
    expect(anchors.length).toBeLessThanOrEqual(5)
    const midAnchor = anchors[Math.floor(anchors.length / 2)]
    expect(Math.abs(midAnchor.y - 0.5)).toBeLessThan(0.025)
  })

  it('keeps all segments strictly C0-connected after dragging any segment or Spiral', () => {
    const proto = getPrototypeById('paris-winter-street').canonical
    const moved = [...proto]
    if (moved[3].position === 'Spiral') {
      moved[3] = { ...moved[3], turns: 3.0, rise: 0.2, center: { x: 0.55, y: 0.7 } }
    }
    const synced = syncAdjacentJunctions(moved, 3)
    for (let i = 0; i < synced.length - 1; i++) {
      const a = segmentEndpoints(synced[i]).end
      const b = segmentEndpoints(synced[i + 1]).start
      expect(dist(a, b)).toBeLessThan(1e-4)
    }
  })

  it('slides helical Spiral start junction along the spiral without moving the lamppost axis or top', () => {
    const proto = getPrototypeById('paris-winter-street').canonical
    const lamp = proto[3]
    expect(lamp.position).toBe('Spiral')
    if (lamp.position !== 'Spiral') return
    const origX = lamp.center.x
    const origTop = segmentEndpoints(lamp).end
    const nextLampRaw = slideOrbitEndpoint(lamp, 'start', { x: lamp.center.x, y: lamp.center.y - 0.04 })
    const slid = syncAdjacentJunctions([proto[0], proto[1], proto[2], nextLampRaw], 3)
    const nextLamp = slid[3]
    expect(nextLamp.position).toBe('Spiral')
    if (nextLamp.position === 'Spiral') {
      expect(nextLamp.center.x).toBeCloseTo(origX, 5)
      expect(segmentEndpoints(nextLamp).end.x).toBeCloseTo(origTop.x, 4)
      expect(segmentEndpoints(nextLamp).end.y).toBeCloseTo(origTop.y, 4)
      expect(dist(segmentEndpoints(slid[2]).end, segmentEndpoints(nextLamp).start)).toBeLessThan(1e-4)
    }
  })

  it('keeps Transition strictly connected across different depths between Follow rail and Spiral', () => {
    const proto = getPrototypeById('paris-winter-street').canonical
    const lamp = proto[3]
    if (lamp.position !== 'Spiral') return
    const tallerLamp = { ...lamp, turns: 1.64, rise: 0.11, rx: 0.055 }

    const transition = {
      id: proto[2].id,
      position: 'Transition' as const,
      orientation: 'Forward' as const,
      start: segmentEndpoints(proto[1]).end,
      end: segmentEndpoints(proto[3]).start,
      rawSubStroke: proto[2].rawSubStroke,
    }
    const synced = syncAdjacentJunctions([proto[0], proto[1], transition, tallerLamp], 3)
    expect(dist(segmentEndpoints(synced[1]).end, segmentEndpoints(synced[2]).start)).toBeLessThan(1e-4)
    expect(dist(segmentEndpoints(synced[2]).end, segmentEndpoints(synced[3]).start)).toBeLessThan(1e-4)
  })

  it('infers appended segment type from drag gesture, splits segments, and deletes cleanly', () => {
    const linear = inferAppendSegment(line({ x: 0.2, y: 0.5 }, { x: 0.6, y: 0.52 }, 10), 'add-1')
    expect(linear.position).toBe('Transition')
    const vert = inferAppendSegment(line({ x: 0.5, y: 0.6 }, { x: 0.51, y: 0.2 }, 10), 'add-2')
    expect(vert.position).toBe('Transition')

    const split = splitCanonicalSegment(linear, { x: 0.4, y: 0.5 }, 'add-1b')
    expect(split).not.toBeNull()
    if (split) {
      expect(dist(segmentEndpoints(split[0]).end, segmentEndpoints(split[1]).start)).toBeLessThan(1e-5)
    }

    const proto = getPrototypeById('paris-winter-street').canonical
    const afterDelete = deleteCanonicalSegment(proto, 2)
    expect(afterDelete).toHaveLength(3)
  })
})
