import type { MotionSegment, Point2D } from './types'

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
): Promise<Blob> {
  const bitmap = await createImageBitmap(image)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not export the image')
  ctx.drawImage(bitmap, 0, 0)
  ctx.lineWidth = Math.max(bitmap.width, bitmap.height) * 0.0045
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  if (segments?.length) {
    segments.forEach((segment, index) => {
      const points = segmentPoints(spans, segment)
      if (points.length < 2) return
      ctx.beginPath()
      trace(ctx, points, bitmap.width, bitmap.height)
      ctx.strokeStyle = segmentColors[index % segmentColors.length]
      ctx.stroke()
    })
  } else if (stroke && stroke.length >= 2) {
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
