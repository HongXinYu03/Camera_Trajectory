import drawablePrompt from '../../agent/prompts/drawable.md?raw'
import type { MotionSegment, OrientationType, Point2D, PositionType } from './types'

export const INFER_URL = 'http://175.178.152.10:5503/v1/infer'

const POSITIONS = new Set<PositionType>(['Dolly', 'Truck', 'Pedestal', 'Orbit', 'Path Follow', 'Weave'])
const ALLOWED: Record<PositionType, OrientationType[]> = {
  Orbit: ['Aim'],
  Weave: ['Aim', 'Lock', 'Forward'],
  'Path Follow': ['Forward', 'Aim'],
  Dolly: ['Aim', 'Lock', 'Forward'],
  Truck: ['Aim', 'Lock'],
  Pedestal: ['Aim', 'Lock'],
}

export function readSegments(body: unknown, pointCount: number): MotionSegment[] {
  if (!body || typeof body !== 'object' || !Array.isArray((body as { segments?: unknown }).segments)) {
    throw new Error('Inference returned no segments')
  }
  const raw = (body as { segments: unknown[] }).segments
  if (raw.length === 0) throw new Error('Inference returned no segments')
  const segments = raw.map((item, index) => readSegment(item, index, pointCount))
  if (segments[0].startIndex !== 0 || segments[segments.length - 1].endIndex !== pointCount - 1) {
    throw new Error('Inference segments do not cover the stroke')
  }
  for (let i = 1; i < segments.length; i++) {
    if (segments[i - 1].endIndex !== segments[i].startIndex) {
      throw new Error('Inference segments do not meet')
    }
  }
  return segments
}

function readSegment(item: unknown, index: number, pointCount: number): MotionSegment {
  if (!item || typeof item !== 'object') throw new Error(`Segment ${index + 1} is unreadable`)
  const row = item as Record<string, unknown>
  const position = row.position
  const orientation = row.orientation
  if (typeof position !== 'string' || !POSITIONS.has(position as PositionType)) {
    throw new Error(`Segment ${index + 1} has an unknown position`)
  }
  const allowed = ALLOWED[position as PositionType]
  if (typeof orientation !== 'string' || !allowed.includes(orientation as OrientationType)) {
    throw new Error(`Segment ${index + 1} has an illegal orientation`)
  }
  const startIndex = row.startIndex
  const endIndex = row.endIndex
  if (typeof startIndex !== 'number' || typeof endIndex !== 'number' || !Number.isInteger(startIndex) || !Number.isInteger(endIndex)) {
    throw new Error(`Segment ${index + 1} has invalid indices`)
  }
  if (startIndex < 0 || endIndex >= pointCount || endIndex <= startIndex) {
    throw new Error(`Segment ${index + 1} points outside the stroke`)
  }
  const segment: MotionSegment = {
    startIndex,
    endIndex,
    position: position as PositionType,
    orientation: orientation as OrientationType,
  }
  if (typeof row.targetSubject === 'string') segment.targetSubject = row.targetSubject
  if (typeof row.affordancePrior === 'string') segment.affordancePrior = row.affordancePrior
  const anchor = row.targetAnchor
  if (anchor && typeof anchor === 'object') {
    const point = anchor as { x?: unknown; y?: unknown }
    if (typeof point.x === 'number' && typeof point.y === 'number') segment.targetAnchor = { x: point.x, y: point.y }
  }
  if (segment.orientation === 'Aim' && !segment.targetAnchor) {
    throw new Error(`Segment ${index + 1} is missing its aim point`)
  }
  return segment
}

export async function strokeOverlay(image: Blob, curve: Point2D[], knots: Point2D[]): Promise<Blob> {
  const bitmap = await createImageBitmap(image)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not draw the stroke overlay')
  ctx.strokeStyle = '#E23B3B'
  ctx.lineWidth = Math.max(bitmap.width, bitmap.height) * 0.006
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  curve.forEach((point, index) => {
    const x = point.x * bitmap.width
    const y = point.y * bitmap.height
    if (index === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  })
  ctx.stroke()
  const scale = Math.max(bitmap.width, bitmap.height)
  ctx.font = `${Math.max(12, Math.round(scale * 0.028))}px sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  knots.forEach((point, index) => {
    const x = point.x * bitmap.width
    const y = point.y * bitmap.height
    const next = knots[Math.min(index + 1, knots.length - 1)]
    const prev = knots[Math.max(index - 1, 0)]
    const length = Math.hypot(next.x - prev.x, next.y - prev.y) || 1
    const offset = scale * 0.032
    ctx.beginPath()
    ctx.arc(x, y, scale * 0.008, 0, Math.PI * 2)
    ctx.fillStyle = '#ffffff'
    ctx.fill()
    ctx.lineWidth = scale * 0.002
    ctx.strokeStyle = '#E23B3B'
    ctx.stroke()
    ctx.fillStyle = '#1e293b'
    ctx.fillText(String(index), x + ((prev.y - next.y) / length) * offset, y + ((next.x - prev.x) / length) * offset)
  })
  bitmap.close()
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('Could not draw the stroke overlay')
  return blob
}

function logImage(label: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const image = new Image()
  image.src = url
  console.log(label, image)
}

export async function inferStroke(image: Blob, knots: Point2D[], curve: Point2D[], signal: AbortSignal): Promise<MotionSegment[]> {
  const overlay = await strokeOverlay(image, curve, knots)
  const body = new FormData()
  const prompt = drawablePrompt.trim()
  body.append('image', image, 'image.png')
  body.append('overlay', overlay, 'overlay.png')
  body.append('points', JSON.stringify(knots))
  body.append('prompt', prompt)
  console.group('Qwen request')
  logImage('image', image)
  logImage('overlay', overlay)
  console.log('points', knots)
  console.log('prompt', prompt)
  console.groupEnd()
  let response: Response
  try {
    response = await fetch(INFER_URL, { method: 'POST', body, signal })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw new Error('Inference timed out')
    throw new Error('Could not reach Qwen')
  }
  const text = await response.text()
  let payload: unknown = null
  if (text) {
    try {
      payload = JSON.parse(text)
    } catch {
      console.log('Qwen output', text)
      throw new Error('Inference returned unreadable JSON')
    }
  }
  console.log('Qwen output', payload)
  if (!response.ok) {
    const detail = payload && typeof payload === 'object' ? (payload as { detail?: unknown }).detail : undefined
    throw new Error(typeof detail === 'string' && detail ? detail : `Inference failed (${response.status})`)
  }
  return readSegments(payload, knots.length)
}
