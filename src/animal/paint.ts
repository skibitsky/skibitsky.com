import { bodyChunks, GIRTH, type Shape, type Tone } from './body.ts'
import { clamp, distance, lerp, type Point } from './geometry.ts'

export type Palette = Record<'pressed' | 'shadow' | 'blade' | Tone, string>

export type Head = {
  at: Point
  /** Direction the face points along the ground, in radians. A quarter turn faces the visitor. */
  yaw: number
  /** Height above the ground. */
  lift: number
  /** 0 when the head is folded away and looks like the end of a letter, 1 when it is out. */
  out: number
  eyesOpen: number
  /** Extra angle of the ears from hanging straight down, in radians. */
  ears: number
  /** 0 to 1. Pushes the muzzle forward. */
  sniff: number
}

export type Foot = { at: Point; hip: Point; lift: number }

/** Runs from the middle of the first segment to the middle of the last, so that overlapping strips meet smoothly. */
function curveAlong(ctx: CanvasRenderingContext2D, points: Point[], from: number, to: number, dx: number, dy: number) {
  ctx.lineTo((points[from].x + points[from + 1].x) / 2 + dx, (points[from].y + points[from + 1].y) / 2 + dy)
  for (let i = from + 1; i < to; i++) {
    const p = points[i]
    const next = points[i + 1]
    ctx.quadraticCurveTo(p.x + dx, p.y + dy, (p.x + next.x) / 2 + dx, (p.y + next.y) / 2 + dy)
  }
}

function fillShape(ctx: CanvasRenderingContext2D, { points, round }: Shape, dx = 0, dy = 0) {
  const last = points.length - 1
  const half = points.length / 2
  ctx.beginPath()
  if (round) curveAlong(ctx, [...points, points[0], points[1]], 0, last + 2, dx, dy)
  else {
    curveAlong(ctx, points, 0, half - 1, dx, dy)
    curveAlong(ctx, points, half, last, dx, dy)
  }
  ctx.fill()
}

function paintShapes(ctx: CanvasRenderingContext2D, shapes: Shape[], palette: Palette) {
  for (const shape of shapes) {
    ctx.fillStyle = palette[shape.tone]
    fillShape(ctx, shape)
  }
}

export function paintBody(ctx: CanvasRenderingContext2D, nodes: Point[], thickness: number[], palette: Palette) {
  const chunks = bodyChunks(nodes, thickness)
  const nodesPerChunk = (nodes.length - 1) / chunks.length
  const middles = chunks.map((_, i) => nodes[Math.min(nodes.length - 1, Math.round((i + 0.5) * nodesPerChunk))])
  chunks.forEach((chunk, i) => {
    const crosses = middles.some((m, j) => j < i - 2 && distance(m, middles[i]) < GIRTH * 4)
    if (crosses) {
      ctx.globalCompositeOperation = 'source-atop'
      ctx.globalAlpha = 0.2
      ctx.fillStyle = palette.outline
      fillShape(ctx, chunk.shadow, 3, 7)
      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = 1
    }
    paintShapes(ctx, chunk.outline, palette)
    if (i > 0) paintShapes(ctx, chunks[i - 1].inside, palette)
    paintShapes(ctx, chunk.inside, palette)
  })
}

export function paintShadow(ctx: CanvasRenderingContext2D, nodes: Point[], thickness: number[], lift: number, palette: Palette) {
  const tail = 48
  const dx = 6 + lift * 0.5
  const dy = 8 + lift
  ctx.strokeStyle = palette.shadow
  ctx.lineCap = ctx.lineJoin = 'round'
  const stroke = (from: number, to: number, width: number) => {
    ctx.lineWidth = width
    ctx.beginPath()
    for (let i = from; i <= to; i++) ctx.lineTo(nodes[i].x + dx, nodes[i].y + dy)
    ctx.stroke()
  }
  for (let i = 0; i < tail; i++) stroke(i, i + 1, (thickness[i] + 2.5) * 2)
  stroke(tail, nodes.length - 1, (GIRTH + 2.5) * 2)
}

function blob(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, angle: number, fill: string, line?: string) {
  ctx.beginPath()
  ctx.ellipse(x, y, rx, ry, angle, 0, Math.PI * 2)
  if (line) {
    ctx.strokeStyle = line
    ctx.lineWidth = 5.2
    ctx.stroke()
  }
  ctx.fillStyle = fill
  ctx.fill()
}

export function paintFoot(ctx: CanvasRenderingContext2D, foot: Foot, palette: Palette) {
  const y = foot.at.y - foot.lift
  ctx.lineCap = 'round'
  ctx.strokeStyle = palette.outline
  ctx.lineWidth = 15.2
  ctx.beginPath()
  ctx.moveTo(foot.hip.x, foot.hip.y)
  ctx.lineTo(foot.at.x, y)
  ctx.stroke()
  ctx.strokeStyle = palette.coat
  ctx.lineWidth = 10
  ctx.stroke()
}

export function paintHead(ctx: CanvasRenderingContext2D, head: Head, palette: Palette) {
  const { out } = head
  if (out < 0.02) return
  // The face always stays in view. When the dog looks away from the visitor, it turns up instead.
  const away = Math.sin(head.yaw) + 0.5
  const up = clamp((0.3 - away) / 0.8, 0, 1)
  const yaw = Math.atan2(Math.max(away, 0.3), Math.cos(head.yaw))
  const x = head.at.x
  const y = head.at.y - head.lift
  const size = lerp(0.6, 1.2, out)
  const at = (angle: number, reach: number, height: number): Point => ({
    x: x + Math.cos(angle) * reach * size,
    y: y + (Math.sin(angle) * reach * 0.55 - height) * size,
  })

  const ear = (side: 1 | -1) => {
    const angle = yaw + side * 1.45
    const root = at(angle, 24, 15 - up * 4)
    const swing = head.ears * (Math.cos(angle) >= 0 ? -1 : 1)
    const hang = Math.cos(angle) * -0.35 + swing
    ctx.save()
    ctx.translate(root.x, root.y)
    ctx.rotate(hang)
    blob(ctx, 0, 13 * size * out, 9.5 * size, 17 * size * out, 0, side === 1 ? palette.dark : palette.tan, palette.outline)
    ctx.restore()
    return Math.sin(angle)
  }
  const farEars = ([1, -1] as const).filter((side) => Math.sin(yaw + side * 1.45) < -0.1)
  const nearEars = ([1, -1] as const).filter((side) => Math.sin(yaw + side * 1.45) >= -0.1)
  farEars.forEach(ear)
  blob(ctx, x, y - 3 * size, 25 * size, 23 * size, 0, palette.coat, palette.outline)
  const muzzle = at(yaw, 19 + head.sniff * 9, up * 13 - 5)
  blob(ctx, muzzle.x, muzzle.y, 13.5 * size, 11 * size, 0, palette.coat, palette.outline)
  const cheek = at(yaw, 8, 1 + up * 6)
  blob(ctx, cheek.x, cheek.y, 17 * size, 13 * size, 0, palette.coat)
  const nose = at(yaw, 28 + head.sniff * 9, up * 17 - 1)
  blob(ctx, nose.x, nose.y, 6 * size, 4.6 * size, 0, palette.outline)
  for (const side of [1, -1] as const) {
    const angle = yaw + side * 0.66
    if (Math.sin(angle) < -0.45) continue
    const eye = at(angle, 17, 8 + up * 7)
    const open = clamp(head.eyesOpen, 0, 1)
    if (open > 0.15) {
      blob(ctx, eye.x, eye.y, 3.7 * size, 4.4 * size * open, 0, palette.outline)
      blob(ctx, eye.x - 1.2, eye.y - 1.6 * open, 1.2 * size, 1.2 * size * open, 0, palette.coat)
    } else {
      ctx.strokeStyle = palette.outline
      ctx.lineWidth = 2.4
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.arc(eye.x, eye.y - 2, 4.4 * size, 0.25, Math.PI - 0.25)
      ctx.stroke()
    }
  }
  nearEars.forEach(ear)
}
