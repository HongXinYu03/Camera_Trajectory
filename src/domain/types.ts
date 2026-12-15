export interface Point2D {
  x: number
  y: number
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
