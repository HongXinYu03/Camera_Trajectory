import systemPrompt from '../../agent/prompts/Qwen_system_prompt.md?raw'
import purePrompt from '../../agent/prompts/system_prompt_pureintent.md?raw'
import type { InferMode, MotionSegment, OrientationType, Point2D, PositionType } from './types'

export const INFER_URL = 'http://175.178.152.10:5503/v1/infer'
export const PURE_INFER_URL = 'http://175.178.152.10:5503/v1/infer/pure'
export const API_CHAT_URL = '/api/vlm/chat/completions'
export const LOCAL_MODEL_ID = 'qwen-vl-8b-local'

export interface ModelOption {
  id: string
  label: string
}

const configuredApiModels: string[] = typeof __API_MODELS__ !== 'undefined' ? __API_MODELS__ : []

export const MODEL_OPTIONS: ModelOption[] = [
  { id: LOCAL_MODEL_ID, label: 'Qwen-VL-8B (Server)' },
  ...configuredApiModels.map((id) => ({ id, label: id })),
]

const POSITIONS = new Set<PositionType>(['Dolly', 'Truck', 'Pedestal', 'Orbit', 'Path Follow', 'Weave'])
const ALLOWED: Record<PositionType, OrientationType[]> = {
  Orbit: ['Aim'],
  Weave: ['Aim', 'Lock', 'Forward'],
  'Path Follow': ['Forward', 'Aim', 'Lock'],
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
    if (segments[i - 1].endIndex + 1 !== segments[i].startIndex) {
      throw new Error('Inference segments do not meet')
    }
  }
  return segments
}

function readSegment(item: unknown, index: number, pointCount: number): MotionSegment {
  if (!item || typeof item !== 'object') throw new Error(`Segment ${index + 1} is unreadable`)
  const row = item as Record<string, unknown>
  const rawPosition = row.position === 'Follow' ? 'Path Follow' : row.position
  const orientation = row.orientation
  if (typeof rawPosition !== 'string' || !POSITIONS.has(rawPosition as PositionType)) {
    throw new Error(`Segment ${index + 1} has an unknown position`)
  }
  const position = rawPosition as PositionType
  const allowed = ALLOWED[position]
  if (typeof orientation !== 'string' || !allowed.includes(orientation as OrientationType)) {
    throw new Error(`Segment ${index + 1} has an illegal orientation`)
  }
  const startIndex = row.startIndex
  const endIndex = row.endIndex
  if (typeof startIndex !== 'number' || typeof endIndex !== 'number' || !Number.isInteger(startIndex) || !Number.isInteger(endIndex)) {
    throw new Error(`Segment ${index + 1} has invalid indices`)
  }
  if (startIndex < 0 || endIndex >= pointCount || endIndex < startIndex) {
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

function strokeLine(ctx: CanvasRenderingContext2D, points: Point2D[], width: number, height: number) {
  ctx.beginPath()
  points.forEach((point, index) => {
    const x = point.x * width
    const y = point.y * height
    if (index === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  })
  ctx.stroke()
}

async function canvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('Could not draw the stroke overlay')
  return blob
}

export async function renderComposite(image: Blob, curve: Point2D[]): Promise<Blob> {
  const bitmap = await createImageBitmap(image)
  const width = bitmap.width
  const height = bitmap.height
  const composite = document.createElement('canvas')
  composite.width = width
  composite.height = height
  const compositeCtx = composite.getContext('2d')
  if (!compositeCtx) {
    bitmap.close()
    throw new Error('Could not draw the stroke overlay')
  }
  compositeCtx.drawImage(bitmap, 0, 0)
  compositeCtx.strokeStyle = '#E23B3B'
  compositeCtx.lineWidth = Math.max(width, height) * 0.006
  compositeCtx.lineCap = 'round'
  compositeCtx.lineJoin = 'round'
  strokeLine(compositeCtx, curve, width, height)
  bitmap.close()
  return canvasBlob(composite)
}

export async function requestImages(image: Blob, curve: Point2D[], spans: Point2D[][]): Promise<{ composite: Blob; segmentMap: Blob }> {
  const bitmap = await createImageBitmap(image)
  const width = bitmap.width
  const height = bitmap.height
  const composite = document.createElement('canvas')
  composite.width = width
  composite.height = height
  const compositeCtx = composite.getContext('2d')
  const segmentMap = document.createElement('canvas')
  segmentMap.width = width
  segmentMap.height = height
  const mapCtx = segmentMap.getContext('2d')
  if (!compositeCtx || !mapCtx) throw new Error('Could not draw the stroke overlay')
  compositeCtx.drawImage(bitmap, 0, 0)
  mapCtx.fillStyle = '#ffffff'
  mapCtx.fillRect(0, 0, width, height)
  const scale = Math.max(width, height)
  const lineWidth = scale * 0.006
  compositeCtx.strokeStyle = '#E23B3B'
  compositeCtx.lineWidth = lineWidth
  compositeCtx.lineCap = 'round'
  compositeCtx.lineJoin = 'round'
  strokeLine(compositeCtx, curve, width, height)
  const pieceColors = ['#E23B3B', '#3B6E8C']
  const fontSize = Math.max(16, Math.round(scale * 0.02))
  mapCtx.font = `${fontSize}px sans-serif`
  mapCtx.textAlign = 'center'
  mapCtx.textBaseline = 'middle'
  mapCtx.lineCap = 'round'
  mapCtx.lineJoin = 'round'
  const occupied: { x: number; y: number; w: number; h: number }[] = []
  const parked: { index: number; color: string; x: number; y: number }[] = []
  spans.forEach((span, index) => {
    if (span.length < 2) return
    const color = pieceColors[index % pieceColors.length]
    const trim = Math.max(1, Math.floor(span.length * 0.08))
    const body = span.slice(trim, Math.max(trim + 2, span.length - trim))
    mapCtx.strokeStyle = color
    mapCtx.lineWidth = lineWidth
    strokeLine(mapCtx, body, width, height)
    const at = Math.floor(body.length / 2)
    const mid = body[at]
    const before = body[Math.max(0, at - 1)]
    const after = body[Math.min(body.length - 1, at + 1)]
    const tx = (after.x - before.x) * width
    const ty = (after.y - before.y) * height
    const length = Math.hypot(tx, ty) || 1
    const nx = -ty / length
    const ny = tx / length
    const text = String(index)
    const boxW = mapCtx.measureText(text).width + fontSize * 0.8
    const boxH = fontSize * 1.4
    const originX = mid.x * width
    const originY = mid.y * height
    let labelX = originX
    let labelY = originY
    let placed = false
    for (let step = 2; step <= 14 && !placed; step++) {
      for (const side of [1, -1]) {
        const x = originX + nx * fontSize * step * side
        const y = originY + ny * fontSize * step * side
        const box = { x: x - boxW / 2, y: y - boxH / 2, w: boxW, h: boxH }
        const inside = box.x > 4 && box.y > 4 && box.x + box.w < width - 4 && box.y + box.h < height - 4
        const clear = inside && occupied.every((item) => item.x + item.w < box.x || box.x + box.w < item.x || item.y + item.h < box.y || box.y + box.h < item.y)
        if (!clear) continue
        labelX = x
        labelY = y
        occupied.push(box)
        placed = true
        break
      }
    }
    if (!placed) {
      parked.push({ index, color, x: originX, y: originY })
      return
    }
    const bracket = body.map((point) => ({
      x: point.x + (nx * fontSize * 0.7) / width,
      y: point.y + (ny * fontSize * 0.7) / height,
    }))
    mapCtx.strokeStyle = color
    mapCtx.lineWidth = Math.max(2, lineWidth * 0.45)
    strokeLine(mapCtx, bracket, width, height)
    mapCtx.fillStyle = '#ffffff'
    mapCtx.fillRect(labelX - boxW / 2, labelY - boxH / 2, boxW, boxH)
    mapCtx.strokeStyle = color
    mapCtx.lineWidth = Math.max(2, scale * 0.002)
    mapCtx.strokeRect(labelX - boxW / 2, labelY - boxH / 2, boxW, boxH)
    mapCtx.fillStyle = color
    mapCtx.fillText(text, labelX, labelY)
  })
  parked.forEach((item, order) => {
    const text = String(item.index)
    const boxW = mapCtx.measureText(text).width + fontSize * 0.8
    const boxH = fontSize * 1.4
    const labelX = width - boxW / 2 - fontSize
    const labelY = fontSize + order * (boxH + 6)
    mapCtx.strokeStyle = item.color
    mapCtx.lineWidth = Math.max(1, scale * 0.0015)
    mapCtx.beginPath()
    mapCtx.moveTo(item.x, item.y)
    mapCtx.lineTo(labelX, labelY)
    mapCtx.stroke()
    mapCtx.fillStyle = '#ffffff'
    mapCtx.fillRect(labelX - boxW / 2, labelY - boxH / 2, boxW, boxH)
    mapCtx.strokeStyle = item.color
    mapCtx.lineWidth = Math.max(2, scale * 0.002)
    mapCtx.strokeRect(labelX - boxW / 2, labelY - boxH / 2, boxW, boxH)
    mapCtx.fillStyle = item.color
    mapCtx.fillText(text, labelX, labelY)
  })
  bitmap.close()
  return { composite: await canvasBlob(composite), segmentMap: await canvasBlob(segmentMap) }
}

function logImage(label: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const image = new Image()
  image.src = url
  console.log(label, image)
}

export interface InferExchange {
  mode: InferMode
  model: string
  prompt: string
  composite: Blob
  segmentMap: Blob | null
  segments: { id: number }[] | null
  reasoning?: string | null
  response: unknown
}

function withExchange(message: string, exchange: InferExchange) {
  const error = new Error(message) as Error & { exchange: InferExchange }
  error.exchange = exchange
  return error
}

async function blobToApiDataUrl(blob: Blob, maxSide = 1280): Promise<string> {
  const bitmap = await createImageBitmap(blob)
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(11, Math.round(bitmap.width * scale))
  canvas.height = Math.max(11, Math.round(bitmap.height * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    bitmap.close()
    throw new Error('Could not encode image')
  }
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return canvas.toDataURL('image/jpeg', 0.85)
}

export function parseChatJson(payload: unknown): Record<string, unknown> {
  const choice = (payload as { choices?: { message?: { content?: unknown }; finish_reason?: unknown }[] } | null)?.choices?.[0]
  if (choice?.finish_reason === 'length') {
    throw new Error('Inference truncated (max_tokens reached)')
  }
  const rawContent = choice?.message?.content
  let text = ''
  if (typeof rawContent === 'string') {
    text = rawContent
  } else if (Array.isArray(rawContent)) {
    text = rawContent
      .map((part) => (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string' ? (part as { text: string }).text : ''))
      .join('')
  }
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim()
  if (!cleaned) throw new Error('Model returned empty response')
  let parsed: unknown
  try {
    parsed = JSON.parse(cleaned)
  } catch {
    throw new Error('Model did not return valid JSON')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Model did not return a JSON object')
  }
  return parsed as Record<string, unknown>
}

async function postInfer(url: string, body: FormData, exchange: InferExchange, signal: AbortSignal): Promise<unknown> {
  let response: Response
  try {
    response = await fetch(url, { method: 'POST', body, signal })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw withExchange('Inference timed out', exchange)
    throw withExchange('Could not reach Qwen', exchange)
  }
  const text = await response.text()
  let payload: unknown = text
  if (text) {
    try {
      payload = JSON.parse(text)
    } catch {
      payload = text
    }
  }
  exchange.response = payload
  console.log('Qwen output', payload)
  if (!response.ok) {
    const detail = payload && typeof payload === 'object' ? (payload as { detail?: unknown }).detail : undefined
    throw withExchange(typeof detail === 'string' && detail ? detail : `Inference failed (${response.status})`, exchange)
  }
  return payload
}

async function postChatInfer(
  model: string,
  prompt: string,
  images: Blob[],
  userText: string,
  thinking: boolean,
  exchange: InferExchange,
  signal: AbortSignal,
): Promise<Record<string, unknown>> {
  const imageUrls = await Promise.all(images.map((blob) => blobToApiDataUrl(blob)))
  const content: ({ type: 'image_url'; image_url: { url: string } } | { type: 'text'; text: string })[] = [
    ...imageUrls.map((url) => ({ type: 'image_url' as const, image_url: { url } })),
    { type: 'text', text: userText },
  ]
  let response: Response
  try {
    response = await fetch(API_CHAT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: thinking ? 8192 : 4096,
        enable_thinking: thinking,
        messages: [
          { role: 'system', content: prompt },
          { role: 'user', content },
        ],
      }),
      signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw withExchange('Inference timed out', exchange)
    throw withExchange('Could not reach API server', exchange)
  }
  const text = await response.text()
  let payload: unknown = text
  if (text) {
    try {
      payload = JSON.parse(text)
    } catch {
      payload = text
    }
  }
  if (!response.ok) {
    exchange.response = payload
    const errObj = payload && typeof payload === 'object' ? (payload as { error?: { message?: unknown }; detail?: unknown }) : null
    const message =
      typeof errObj?.error?.message === 'string'
        ? errObj.error.message
        : typeof errObj?.detail === 'string'
          ? errObj.detail
          : `API request failed (${response.status})`
    throw withExchange(message, exchange)
  }
  const reasoning = (payload as { choices?: { message?: { reasoning_content?: unknown } }[] } | null)?.choices?.[0]?.message?.reasoning_content
  if (typeof reasoning === 'string' && reasoning.trim()) {
    exchange.reasoning = reasoning.trim()
  }
  try {
    const parsed = parseChatJson(payload)
    exchange.response = parsed
    console.log(`${model} output`, parsed)
    return parsed
  } catch (error) {
    exchange.response = payload
    throw withExchange(error instanceof Error ? error.message : 'Inference failed', exchange)
  }
}

export async function inferStroke(
  image: Blob,
  spans: Point2D[][],
  curve: Point2D[],
  signal: AbortSignal,
  model = LOCAL_MODEL_ID,
  thinking = false,
): Promise<{ segments: MotionSegment[]; exchange: InferExchange }> {
  const { composite, segmentMap } = await requestImages(image, curve, spans)
  const prompt = systemPrompt.trim()
  const pieces = spans.map((_, id) => ({ id }))
  const exchange: InferExchange = { mode: 'interactive', model, prompt, composite, segmentMap, segments: pieces, response: null }
  console.group(`Infer request (interactive · ${model})`)
  logImage('image', image)
  logImage('composite', composite)
  logImage('segmentMap', segmentMap)
  console.log('segments', pieces)
  console.log('prompt', prompt)
  console.groupEnd()
  let payload: unknown
  if (model === LOCAL_MODEL_ID) {
    const body = new FormData()
    body.append('image', image, 'image.png')
    body.append('composite', composite, 'composite.png')
    body.append('segmentMap', segmentMap, 'segments.png')
    body.append('segments', JSON.stringify(pieces))
    body.append('prompt', prompt)
    payload = await postInfer(INFER_URL, body, exchange, signal)
  } else {
    const userText = `小段编号共 ${pieces.length} 段（0 到 ${pieces.length - 1}）：${JSON.stringify(pieces)}。请根据输入的三张图像，按要求只输出 JSON。`
    payload = await postChatInfer(model, prompt, [image, composite, segmentMap], userText, thinking, exchange, signal)
  }
  try {
    return { segments: readSegments(payload, spans.length), exchange }
  } catch (error) {
    throw withExchange(error instanceof Error ? error.message : 'Inference failed', exchange)
  }
}

export async function inferPure(
  image: Blob,
  curve: Point2D[],
  signal: AbortSignal,
  model = LOCAL_MODEL_ID,
  thinking = false,
): Promise<{ data: Record<string, unknown>; exchange: InferExchange }> {
  const composite = await renderComposite(image, curve)
  const prompt = purePrompt.trim()
  const exchange: InferExchange = { mode: 'pure', model, prompt, composite, segmentMap: null, segments: null, response: null }
  console.group(`Infer request (pure · ${model})`)
  logImage('image', image)
  logImage('composite', composite)
  console.log('prompt', prompt)
  console.groupEnd()
  if (model === LOCAL_MODEL_ID) {
    const body = new FormData()
    body.append('image', image, 'image.png')
    body.append('composite', composite, 'composite.png')
    body.append('prompt', prompt)
    const payload = await postInfer(PURE_INFER_URL, body, exchange, signal)
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw withExchange('Inference returned invalid JSON', exchange)
    }
    return { data: payload as Record<string, unknown>, exchange }
  }
  const data = await postChatInfer(model, prompt, [image, composite], '请根据输入的两张图像，按要求只输出 JSON。', thinking, exchange, signal)
  return { data, exchange }
}
