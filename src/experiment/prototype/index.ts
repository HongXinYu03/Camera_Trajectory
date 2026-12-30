import { orbitPointAt, sampleCanonicalSegment, segmentEndpoints } from '../../domain/canonical'
import { renderComposite, type InferExchange } from '../../domain/infer'
import { regularizeStrokeToCanonical } from '../../domain/regularize'
import type { CanonicalOrbit, CanonicalSegment, CanonicalSpiral, Point2D } from '../../domain/types'

/**
 * Feature flag for the detachable interactive prototype demo.
 * Set `VITE_ENABLE_PROTOTYPE=false` in `.env.local` to disable it without touching code,
 * or delete `src/experiment/prototype/` when merging into the main system.
 */
export const PROTOTYPE_ENABLED = import.meta.env.VITE_ENABLE_PROTOTYPE !== 'false'

export type PrototypeId = 'paris-winter-street' | 'red-van-road'
export type PrototypeChoice = 'auto' | PrototypeId

export interface PrototypeMatch {
  id: PrototypeId
  title: string
  canonical: CanonicalSegment[]
  mockResponse: Record<string, unknown>
}

export const PROTOTYPE_OPTIONS: { id: PrototypeChoice; label: string }[] = [
  { id: 'auto', label: 'Auto Scene' },
  { id: 'paris-winter-street', label: 'Paris Street (4 segs)' },
  { id: 'red-van-road', label: 'Mountain Road (3 segs)' },
]

function buildParisWinterCanonical(): CanonicalSegment[] {
  const seg1: CanonicalOrbit = {
    id: 'proto-paris-1',
    position: 'Orbit',
    orientation: 'Aim',
    targetSubject: 'Cart',
    targetAnchor: { x: 0.185, y: 0.875 },
    center: { x: 0.185, y: 0.875 },
    rx: 0.082,
    ry: 0.028,
    startAngle: Math.PI,
    turns: 1.32,
    rise: 0,
    clockwise: false,
    descending: true,
    rawSubStroke: [],
  }
  const j1 = orbitPointAt(seg1, 1)
  seg1.rawSubStroke = sampleCanonicalSegment(seg1)

  // Strict stone curb edge around the central snowy traffic island
  const fullCurbRail: Point2D[] = [
    { x: 0.145, y: 0.836 },
    { x: 0.245, y: 0.855 },
    { x: 0.39, y: 0.861 },
    { x: 0.56, y: 0.856 },
    { x: 0.72, y: 0.838 },
    { x: 0.812, y: 0.802 },
    { x: 0.812, y: 0.766 },
    { x: 0.745, y: 0.74 },
    { x: 0.64, y: 0.726 },
  ]
  const seg2: CanonicalSegment = {
    id: 'proto-paris-2',
    position: 'Follow',
    orientation: 'Forward',
    targetSubject: 'Curb Edge',
    anchors: fullCurbRail,
    guideRail: fullCurbRail,
    railRange: [0.12, 0.77],
    railOffset: 0.024,
    rawSubStroke: [],
  }
  seg2.rawSubStroke = sampleCanonicalSegment(seg2)
  const seg2Ends = segmentEndpoints(seg2)
  // Keep seg1.center strictly dead-center on the pushcart; solve exact rx & exitAngle so seg1.end === seg2.start
  const aspect = 0.38
  const dx = seg2Ends.start.x - seg1.center.x
  const dy = seg2Ends.start.y - seg1.center.y
  seg1.rx = Math.max(0.055, Math.hypot(dx, dy / aspect))
  seg1.ry = seg1.rx * aspect
  const exitAngle = Math.atan2(dy / seg1.ry, dx / seg1.rx)
  let delta = -(exitAngle - seg1.startAngle)
  while (delta <= 0) delta += Math.PI * 2
  seg1.turns = 1 + delta / (Math.PI * 2)
  seg1.rawSubStroke = sampleCanonicalSegment(seg1)
  void j1
  const j2 = seg2Ends.end

  const lampCenter: Point2D = { x: 0.508, y: 0.72 }
  const lampRx = 0.036
  const j3: Point2D = { x: lampCenter.x - lampRx, y: lampCenter.y }

  const seg3: CanonicalSegment = {
    id: 'proto-paris-3',
    position: 'Weave',
    orientation: 'Forward',
    targetSubject: 'Trees',
    start: j2,
    end: j3,
    peaks: [
      { x: 0.705, y: 0.752 },
      { x: 0.615, y: 0.698 },
    ],
    // Slender cylinders fitted strictly to the two right-side tree trunks (slightly thinner than trunks)
    obstacles: [
      { base: { x: 0.752, y: 0.768 }, rx: 0.0085, height: 0.21, side: -1 },
      { base: { x: 0.676, y: 0.724 }, rx: 0.0075, height: 0.19, side: 1 },
    ],
    rawSubStroke: [],
  }
  seg3.rawSubStroke = sampleCanonicalSegment(seg3)

  const seg4: CanonicalSpiral = {
    id: 'proto-paris-4',
    position: 'Spiral',
    orientation: 'Aim',
    targetSubject: 'Lamppost',
    targetAnchor: { x: 0.508, y: 0.65 },
    center: lampCenter,
    rx: lampRx,
    ry: 0.015,
    startAngle: Math.PI,
    turns: 2.25,
    rise: 0.145,
    clockwise: true,
    rawSubStroke: [],
  }
  seg4.rawSubStroke = sampleCanonicalSegment(seg4)

  return [seg1, seg2, seg3, seg4]
}

function buildRedVanRoadCanonical(): CanonicalSegment[] {
  const fullRoadRail: Point2D[] = [
    { x: 0.48, y: 0.94 },
    { x: 0.365, y: 0.84 },
    { x: 0.352, y: 0.768 },
    { x: 0.348, y: 0.718 },
    { x: 0.455, y: 0.665 },
    { x: 0.582, y: 0.625 },
    { x: 0.542, y: 0.596 },
    { x: 0.502, y: 0.58 },
    { x: 0.555, y: 0.552 },
    { x: 0.586, y: 0.536 },
    { x: 0.635, y: 0.528 },
  ]

  const seg1: CanonicalSegment = {
    id: 'proto-van-1',
    position: 'Follow',
    orientation: 'Forward',
    targetSubject: 'Winding Road',
    anchors: fullRoadRail,
    guideRail: fullRoadRail,
    railRange: [0.24, 0.93],
    railOffset: 0,
    rawSubStroke: [],
  }
  seg1.rawSubStroke = sampleCanonicalSegment(seg1)
  const j1 = segmentEndpoints(seg1).end

  const houseRx = 0.076
  const houseCenter: Point2D = { x: j1.x + houseRx, y: j1.y }

  const seg2: CanonicalOrbit = {
    id: 'proto-van-2',
    position: 'Orbit',
    orientation: 'Aim',
    targetSubject: 'Cottage',
    targetAnchor: { x: 0.658, y: 0.525 },
    center: houseCenter,
    rx: houseRx,
    ry: 0.028,
    startAngle: Math.PI,
    turns: 0.85,
    rise: 0.018,
    clockwise: true,
    rawSubStroke: [],
  }
  const j2 = orbitPointAt(seg2, 1)
  seg2.rawSubStroke = sampleCanonicalSegment(seg2)

  const seg3: CanonicalSegment = {
    id: 'proto-van-3',
    position: 'Transition',
    orientation: 'Lock',
    targetSubject: 'Mountain',
    start: j2,
    end: { x: j2.x, y: 0.355 },
    rawSubStroke: [],
  }
  seg3.rawSubStroke = sampleCanonicalSegment(seg3)

  return [seg1, seg2, seg3]
}

export function getPrototypeById(id: PrototypeId): PrototypeMatch {
  if (id === 'paris-winter-street') {
    return {
      id: 'paris-winter-street',
      title: 'Paris Winter Street (Cart → Curb Edge → Trees → Lamppost)',
      canonical: buildParisWinterCanonical(),
      mockResponse: {
        mode: 'prototype-preset',
        scene: 'paris-winter-street',
        strokeOverview: 'Orbit around the cart, follow along the stone curb edge, weave between the two trees, and ascend in a helical orbit around the lamppost.',
        segments: [
          { position: 'Orbit', orientation: 'Aim', targetSubject: 'Cart', targetAnchor: { x: 0.185, y: 0.875 } },
          { position: 'Follow', orientation: 'Forward', targetSubject: 'Curb Edge' },
          { position: 'Weave', orientation: 'Forward', targetSubject: 'Trees' },
          { position: 'Spiral', orientation: 'Aim', targetSubject: 'Lamppost', targetAnchor: { x: 0.508, y: 0.65 }, turns: 2.25 },
        ],
      },
    }
  }
  return {
    id: 'red-van-road',
    title: 'Mountain Road (Winding Road → Cottage → Mountain)',
    canonical: buildRedVanRoadCanonical(),
    mockResponse: {
      mode: 'prototype-preset',
      scene: 'red-van-road',
      strokeOverview: 'Follow along the winding mountain road to the cottage, orbit around the cottage, and pedestal upward toward the distant mountain.',
      segments: [
        { position: 'Follow', orientation: 'Forward', targetSubject: 'Winding Road' },
        { position: 'Orbit', orientation: 'Aim', targetSubject: 'Cottage', targetAnchor: { x: 0.658, y: 0.525 } },
        { position: 'Transition', orientation: 'Lock', targetSubject: 'Mountain' },
      ],
    },
  }
}

async function sampleRegionRgb(blob: Blob): Promise<{
  sky: [number, number, number]
  mid: [number, number, number]
  bottom: [number, number, number]
} | null> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null
  try {
    const bitmap = await createImageBitmap(blob)
    const size = 32
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      bitmap.close()
      return null
    }
    ctx.drawImage(bitmap, 0, 0, size, size)
    bitmap.close()
    const data = ctx.getImageData(0, 0, size, size).data

    const avgBox = (x0: number, y0: number, x1: number, y1: number): [number, number, number] => {
      let r = 0
      let g = 0
      let b = 0
      let count = 0
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * size + x) * 4
          r += data[i]
          g += data[i + 1]
          b += data[i + 2]
          count++
        }
      }
      return count ? [r / count, g / count, b / count] : [0, 0, 0]
    }

    return {
      sky: avgBox(10, 1, 22, 6),
      mid: avgBox(8, 11, 24, 17),
      bottom: avgBox(4, 26, 28, 31),
    }
  } catch {
    return null
  }
}

export async function matchPrototypeScene(blob: Blob): Promise<PrototypeMatch | null> {
  const regions = await sampleRegionRgb(blob)
  if (!regions) return null
  const [sr, sg, sb] = regions.sky
  const [mr, mg, mb] = regions.mid
  const [br, bg, bb] = regions.bottom
  const skyLuma = 0.299 * sr + 0.587 * sg + 0.114 * sb
  const bottomLuma = 0.299 * br + 0.587 * bg + 0.114 * bb

  if (sr > 205 && sg > 195 && sr > sb + 8 && mg > mr && mg > mb) {
    return getPrototypeById('red-van-road')
  }
  if (sb >= sr - 6 && skyLuma > 50 && skyLuma < 200 && bottomLuma > 110) {
    return getPrototypeById('paris-winter-street')
  }
  return null
}

export async function runPrototypeInfer(
  image: Blob,
  stroke: Point2D[],
  choice: PrototypeChoice,
): Promise<{ canonical: CanonicalSegment[]; exchange: InferExchange }> {
  const [matched, composite] = await Promise.all([
    choice === 'auto' ? matchPrototypeScene(image) : Promise.resolve(getPrototypeById(choice)),
    renderComposite(image, stroke),
    new Promise((resolve) => window.setTimeout(resolve, 340)),
  ])

  if (matched) {
    return {
      canonical: matched.canonical,
      exchange: {
        mode: 'prototype',
        model: 'Prototype Preset',
        prompt: `Bound prototype scene: ${matched.title}`,
        composite,
        segmentMap: null,
        segments: null,
        response: matched.mockResponse,
      },
    }
  }

  const canonical = await regularizeStrokeToCanonical(stroke, [{ position: 'Follow', orientation: 'Forward' }], image)
  return {
    canonical,
    exchange: {
      mode: 'prototype',
      model: 'Prototype Fallback',
      prompt: 'Unbound image — regularized as single editable Follow segment (click segment to switch type).',
      composite,
      segmentMap: null,
      segments: null,
      response: { segments: [{ position: 'Follow', orientation: 'Forward' }] },
    },
  }
}
