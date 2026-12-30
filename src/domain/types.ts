export interface Point2D {
  x: number
  y: number
}

export type ToolMode = 'draw' | 'pen' | 'edit' | 'hand'
export type InferMode = 'prototype' | 'pure' | 'interactive' | 'whitebox3d'

export interface PenAnchor {
  point: Point2D
  handleIn: Point2D | null
  handleOut: Point2D | null
}

export type PositionType = 'Orbit' | 'Spiral' | 'Follow' | 'Weave' | 'Transition'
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
  proxyNodeId?: string | null
  rawSubStroke: Point2D[]
}

export interface CanonicalTransition extends CanonicalBase {
  position: 'Transition'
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
  /** When true, orbit starts at top (t=0) and descends to base (t=1) */
  descending?: boolean
}

export interface CanonicalSpiral extends CanonicalBase {
  position: 'Spiral'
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

export type CanonicalRadial = CanonicalOrbit | CanonicalSpiral

export interface WeaveObstacleProxy {
  base: Point2D
  rx: number
  height: number
  side: 1 | -1
}

export interface CanonicalWeave extends CanonicalBase {
  position: 'Weave'
  start: Point2D
  end: Point2D
  peaks: [Point2D, Point2D]
  obstacles?: [WeaveObstacleProxy, WeaveObstacleProxy]
}

export interface CanonicalFollow extends CanonicalBase {
  position: 'Follow'
  anchors: Point2D[]
  guideRail?: Point2D[]
  railRange?: [number, number]
  railOffset?: number
}

export type CanonicalSegment =
  | CanonicalOrbit
  | CanonicalSpiral
  | CanonicalFollow
  | CanonicalWeave
  | CanonicalTransition

export interface WhiteBoxWireframe2D {
  node_id: string
  label: string
  proxy_type: string
  lines: [number, number][][]
}

export interface WhiteBoxReprojectedSpan {
  index: number
  kind: string
  proxy_node_id: string | null
  color: string
  runs: {
    occluded: boolean
    points_2d: [number, number][]
  }[]
}

export interface WhiteBoxSegment3D {
  index: number
  kind: string
  proxy_node_id: string | null
  dim: number
  params: number[]
  points_3d: [number, number, number][]
}

export interface WhiteBoxProxy3D {
  proxy_type: 'cylinder' | 'pole' | 'ribbon' | 'portal' | 'wall'
  node_id: string
  label: string
  source_prototype: string
  center_2d?: [number, number]
  base_center?: [number, number, number]
  axis?: [number, number, number]
  radius?: number
  height?: number
  points_3d?: [number, number, number][]
  half_width?: number
  subtype?: string
  closed?: boolean
  portal_center?: [number, number, number]
  n_pass?: [number, number, number]
  b_span?: [number, number, number]
  up?: [number, number, number]
  width?: number
  pillar_radius?: number
  p1?: [number, number, number]
  p2?: [number, number, number]
  n_safe?: [number, number, number]
  thickness?: number
}

export interface WhiteBoxOverlay {
  scene_id: string
  depth_mode: string
  segmenter?: 'vlm' | 'heuristic' | 'heuristic_fallback' | 'client_edit'
  vlm_model?: string | null
  vlm_elapsed_ms?: number
  vlm_segments?: {
    t_start: number
    t_end: number
    kind: string
    proxy_node_id: string | null
    direction?: string
    rationale?: string
  }[] | null
  vlm_error?: string | null
  round_index: number
  elapsed_ms: number
  total_energy: number
  min_clearance_m: number
  energy_breakdown: Record<string, number>
  params_flat: number[]
  segments: WhiteBoxSegment3D[]
  reprojected_spans: WhiteBoxReprojectedSpan[]
  wireframes_2d: WhiteBoxWireframe2D[]
  scene_3d: {
    scene_id: string
    depth_mode: string
    camera: {
      width: number
      height: number
      aspect?: number
      fov_y_deg: number
      cam_height: number
      pitch_deg: number
      pos: [number, number, number]
    }
    proxies: WhiteBoxProxy3D[]
  }
}
