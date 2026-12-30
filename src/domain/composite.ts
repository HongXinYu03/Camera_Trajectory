import { POSITION_META, sampleCanonicalSegment, sampleOrbitSplit, segmentTransitionBridge } from './canonical'
import type { CanonicalSegment, MotionSegment, Point2D } from './types'

const segmentColors = ['#3B6E8C', '#B86A45', '#3E7C6F', '#7B5B8C', '#A3843A', '#4E6E8C']

function trace(ctx: CanvasRenderingContext2D, points: Point2D[], width: number, height: number) {
  points.forEach((point, index) => {
    const x = point.x * width
    const y = point.y * height
    if (index === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  })
}

function segmentPoints(spans: Point2D[][] | null, segment: MotionSegment): Point2D[] {
  const points: Point2D[] = []
  for (let index = segment.startIndex; index <= segment.endIndex; index++) {
    const span = spans?.[index]
    if (!span?.length) continue
    if (points.length === 0) points.push(...span)
    else points.push(...span.slice(1))
  }
  return points
}

export async function compositePng(
  image: Blob,
  stroke: Point2D[] | null,
  spans: Point2D[][] | null,
  segments: MotionSegment[] | null,
  canonical: CanonicalSegment[] | null = null,
): Promise<Blob> {
  const bitmap = await createImageBitmap(image)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not export the image')
  ctx.drawImage(bitmap, 0, 0)
  const baseWidth = Math.max(bitmap.width, bitmap.height) * 0.0046
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  if (canonical?.length) {
    for (let i = 0; i < canonical.length - 1; i++) {
      const bridge = segmentTransitionBridge(canonical[i], canonical[i + 1])
      if (!bridge) continue
      const p0 = bridge[0]
      const pEnd = bridge[bridge.length - 1]
      const grad = ctx.createLinearGradient(p0.x * bitmap.width, p0.y * bitmap.height, pEnd.x * bitmap.width, pEnd.y * bitmap.height)
      grad.addColorStop(0, POSITION_META[canonical[i].position].color)
      grad.addColorStop(1, POSITION_META[canonical[i + 1].position].color)
      ctx.setLineDash([])
      ctx.beginPath()
      trace(ctx, bridge, bitmap.width, bitmap.height)
      ctx.lineWidth = baseWidth * 1.9
      ctx.strokeStyle = 'rgba(255,255,255,0.84)'
      ctx.stroke()
      ctx.lineWidth = baseWidth * 1.05
      ctx.strokeStyle = grad
      ctx.stroke()
    }
    ctx.setLineDash([])
    canonical.forEach((seg) => {
      const color = POSITION_META[seg.position].color
      if (seg.position === 'Orbit' || seg.position === 'Spiral') {
        const split = sampleOrbitSplit(seg)
        for (const pts of split.back) {
          ctx.beginPath()
          trace(ctx, pts, bitmap.width, bitmap.height)
          ctx.setLineDash([])
          ctx.lineWidth = baseWidth * 1.6
          ctx.strokeStyle = 'rgba(255,255,255,0.72)'
          ctx.stroke()
          ctx.setLineDash([baseWidth * 1.8, baseWidth * 1.4])
          ctx.lineWidth = baseWidth * 0.85
          ctx.strokeStyle = color
          ctx.stroke()
        }
        ctx.setLineDash([])
        for (const pts of split.front) {
          ctx.beginPath()
          trace(ctx, pts, bitmap.width, bitmap.height)
          ctx.lineWidth = baseWidth * 1.9
          ctx.strokeStyle = 'rgba(255,255,255,0.85)'
          ctx.stroke()
          ctx.lineWidth = baseWidth * 1.1
          ctx.strokeStyle = color
          ctx.stroke()
        }
      } else {
        const pts = sampleCanonicalSegment(seg)
        if (pts.length < 2) return
        ctx.setLineDash([])
        ctx.beginPath()
        trace(ctx, pts, bitmap.width, bitmap.height)
        ctx.lineWidth = baseWidth * 1.9
        ctx.strokeStyle = 'rgba(255,255,255,0.84)'
        ctx.stroke()
        ctx.lineWidth = baseWidth * 1.05
        ctx.strokeStyle = color
        ctx.stroke()
      }
    })
  } else if (segments?.length) {
    ctx.lineWidth = baseWidth
    segments.forEach((segment, index) => {
      const points = segmentPoints(spans, segment)
      if (points.length < 2) return
      ctx.beginPath()
      trace(ctx, points, bitmap.width, bitmap.height)
      ctx.strokeStyle = segmentColors[index % segmentColors.length]
      ctx.stroke()
    })
  } else if (stroke && stroke.length >= 2) {
    ctx.lineWidth = baseWidth
    ctx.beginPath()
    trace(ctx, stroke, bitmap.width, bitmap.height)
    ctx.strokeStyle = '#E23B3B'
    ctx.stroke()
  }
  bitmap.close()
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('Could not export the image')
  return blob
}
