export interface Point2D {
  x: number
  y: number
}

export type ToolMode = 'draw' | 'pen' | 'edit' | 'hand'
export type InferMode = 'prototype' | 'pure' | 'interactive'

export interface PenAnchor {
  point: Point2D
  handleIn: Point2D | null
  handleOut: Point2D | null
}

export type PositionType = 'Dolly' | 'Truck' | 'Pedestal' | 'Orbit' | 'Path Follow' | 'Weave'
export type OrientationType = 'Aim' | 'Lock' | 'Forward'

export interface MotionSegment {
  startIndex: number
  endIndex: number
  position: PositionType
  orientation: OrientationType
  targetSubject?: string
  targetAnchor?: Point2D
  affordancePrior?: string
}

export interface IntentSegment {
  position: PositionType
  orientation: OrientationType
  targetSubject?: string
  targetAnchor?: Point2D
  objectMorphology?: string
  affordancePrior?: string
  rationale?: string
}

interface CanonicalBase {
  id: string
  orientation: OrientationType
  targetSubject?: string
  targetAnchor?: Point2D
  rawSubStroke: Point2D[]
}

export interface CanonicalTruck extends CanonicalBase {
  position: 'Truck'
  start: Point2D
  end: Point2D
}

export interface CanonicalPedestal extends CanonicalBase {
  position: 'Pedestal'
  start: Point2D
  end: Point2D
}

export interface CanonicalDolly extends CanonicalBase {
  position: 'Dolly'
  start: Point2D
  end: Point2D
}

export interface CanonicalOrbit extends CanonicalBase {
  position: 'Orbit'
  center: Point2D
  rx: number
  ry: number
  startAngle: number
  turns: number
  rise: number
  clockwise: boolean
  /** When true, spiral starts at top (t=0) and descends to base (t=1) */
  descending?: boolean
}

export interface CanonicalWeave extends CanonicalBase {
  position: 'Weave'
  start: Point2D
  end: Point2D
  peaks: [Point2D, Point2D]
}

export interface CanonicalFollow extends CanonicalBase {
  position: 'Path Follow'
  anchors: Point2D[]
  guideRail?: Point2D[]
  railRange?: [number, number]
  railOffset?: number
}

export type CanonicalSegment =
  | CanonicalTruck
  | CanonicalPedestal
  | CanonicalDolly
  | CanonicalOrbit
  | CanonicalWeave
  | CanonicalFollow
