import { orbitPointAt, sampleCanonicalSegment } from '../../domain/canonical'
import { renderComposite, type InferExchange } from '../../domain/infer'
import { regularizeStrokeToCanonical } from '../../domain/regularize'
import type { CanonicalOrbit, CanonicalSegment, Point2D } from '../../domain/types'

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
  { id: 'paris-winter-street', label: '巴黎街景 (4段)' },
  { id: 'red-van-road', label: '乡村弯路 (3段)' },
]

function buildParisWinterCanonical(): CanonicalSegment[] {
  const seg1: CanonicalOrbit = {
    id: 'proto-paris-1',
    position: 'Orbit',
    orientation: 'Aim',
    targetSubject: '小推车',
    targetAnchor: { x: 0.185, y: 0.875 },
    center: { x: 0.185, y: 0.875 },
    rx: 0.082,
    ry: 0.028,
    startAngle: 0.65,
    turns: 1.0,
    rise: 0,
    clockwise: true,
    rawSubStroke: [],
  }
  const j1 = orbitPointAt(seg1, 1)
  seg1.rawSubStroke = sampleCanonicalSegment(seg1)

  const j2: Point2D = { x: 0.795, y: 0.762 }
  const seg2: CanonicalSegment = {
    id: 'proto-paris-2',
    position: 'Path Follow',
    orientation: 'Forward',
    targetSubject: '马路边缘',
    anchors: [
      j1,
      { x: 0.44, y: 0.895 },
      { x: 0.66, y: 0.878 },
      { x: 0.815, y: 0.832 },
      j2,
    ],
    rawSubStroke: [],
  }
  seg2.rawSubStroke = sampleCanonicalSegment(seg2)

  const lampCenter: Point2D = { x: 0.508, y: 0.72 }
  const lampRx = 0.036
  const j3: Point2D = { x: lampCenter.x - lampRx, y: lampCenter.y }

  const seg3: CanonicalSegment = {
    id: 'proto-paris-3',
    position: 'Weave',
    orientation: 'Forward',
    targetSubject: '两棵树之间',
    start: j2,
    end: j3,
    peaks: [
      { x: 0.705, y: 0.752 },
      { x: 0.615, y: 0.698 },
    ],
    rawSubStroke: [],
  }
  seg3.rawSubStroke = sampleCanonicalSegment(seg3)

  const seg4: CanonicalOrbit = {
    id: 'proto-paris-4',
    position: 'Orbit',
    orientation: 'Aim',
    targetSubject: '灯柱',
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
  const houseCenter: Point2D = { x: 0.658, y: 0.536 }
  const houseRx = 0.076
  const j1: Point2D = { x: houseCenter.x - houseRx, y: houseCenter.y }

  const seg1: CanonicalSegment = {
    id: 'proto-van-1',
    position: 'Path Follow',
    orientation: 'Forward',
    targetSubject: '蜿蜒小路',
    anchors: [
      { x: 0.365, y: 0.755 },
      { x: 0.328, y: 0.718 },
      { x: 0.475, y: 0.668 },
      { x: 0.605, y: 0.618 },
      { x: 0.558, y: 0.578 },
      j1,
    ],
    rawSubStroke: [],
  }
  seg1.rawSubStroke = sampleCanonicalSegment(seg1)

  const seg2: CanonicalOrbit = {
    id: 'proto-van-2',
    position: 'Orbit',
    orientation: 'Aim',
    targetSubject: '烟囱农舍',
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
    position: 'Pedestal',
    orientation: 'Lock',
    targetSubject: '远山',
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
      title: '巴黎冬日街景（小推车 → 马路边缘 → 两棵树 → 灯柱）',
      canonical: buildParisWinterCanonical(),
      mockResponse: {
        mode: 'prototype-preset',
        scene: 'paris-winter-street',
        strokeOverview: '左下方绕小推车环绕，紧接着沿马路边缘跟随，随后在两棵树之间穿梭，最后沿灯柱螺旋环绕上升。',
        segments: [
          { position: 'Orbit', orientation: 'Aim', targetSubject: '小推车', targetAnchor: { x: 0.185, y: 0.875 } },
          { position: 'Follow', orientation: 'Forward', targetSubject: '马路边缘' },
          { position: 'Weave', orientation: 'Forward', targetSubject: '两棵树之间' },
          { position: 'Orbit', orientation: 'Aim', targetSubject: '灯柱', targetAnchor: { x: 0.508, y: 0.65 }, turns: 2.25 },
        ],
      },
    }
  }
  return {
    id: 'red-van-road',
    title: '乡村弯路（弯路跟随 → 烟囱环绕 → 远山上升）',
    canonical: buildRedVanRoadCanonical(),
    mockResponse: {
      mode: 'prototype-preset',
      scene: 'red-van-road',
      strokeOverview: '从面包车前方沿蜿蜒白色小路跟随至农舍，绕烟囱农舍环绕后垂直上升至远山。',
      segments: [
        { position: 'Follow', orientation: 'Forward', targetSubject: '蜿蜒小路' },
        { position: 'Orbit', orientation: 'Aim', targetSubject: '烟囱农舍', targetAnchor: { x: 0.658, y: 0.525 } },
        { position: 'Pedestal', orientation: 'Lock', targetSubject: '远山' },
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

  const canonical = await regularizeStrokeToCanonical(stroke, [{ position: 'Path Follow', orientation: 'Forward' }], image)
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
