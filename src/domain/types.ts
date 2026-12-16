export interface Point2D {
  x: number
  y: number
}

export type ToolMode = 'draw' | 'hand' | 'pen'
export type InferMode = 'interactive' | 'pure'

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
