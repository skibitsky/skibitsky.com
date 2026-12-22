export type Point = { x: number; y: number }

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function lerp(from: number, to: number, amount: number): number {
  return from + (to - from) * amount
}

/** Moves a value towards a target at a rate that does not depend on the frame rate. */
export function approach(value: number, target: number, rate: number, dt: number): number {
  return lerp(target, value, Math.exp(-rate * dt))
}

export function pathLength(points: Point[]): number {
  let total = 0
  for (let i = 1; i < points.length; i++) {
    total += distance(points[i - 1], points[i])
  }
  return total
}

export function resample(points: Point[], spacing: number): Point[] {
  const result = [points[0]]
  let carried = 0
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    const step = distance(a, b)
    if (step === 0) continue
    let along = spacing - carried
    while (along <= step) {
      result.push({ x: lerp(a.x, b.x, along / step), y: lerp(a.y, b.y, along / step) })
      along += spacing
    }
    carried = step - (along - spacing)
  }
  return result
}

export function smooth(points: Point[], passes: number): Point[] {
  let current = points
  for (let pass = 0; pass < passes; pass++) {
    current = current.map((p, i) => {
      const before = current[i - 1]
      const after = current[i + 1]
      if (!before || !after) return p
      return { x: (before.x + 2 * p.x + after.x) / 4, y: (before.y + 2 * p.y + after.y) / 4 }
    })
  }
  return current
}

/**
 * Pushes the two sides of every bend that is tighter than `radius` apart, so that a fold becomes a loop.
 * Call it repeatedly. Points that move are replaced, never changed in place.
 */
export function openBends(points: Point[], spacing: number, radius: number) {
  for (const reach of [2, 4, 6]) {
    const narrowest = 2 * radius * Math.sin(Math.min((reach * spacing) / radius, Math.PI / 2))
    for (let i = reach; i < points.length - reach; i++) {
      const a = points[i - reach]
      const b = points[i + reach]
      const gap = distance(a, b)
      if (gap >= narrowest) continue
      const tip = { x: 2 * points[i].x - a.x - b.x, y: 2 * points[i].y - a.y - b.y }
      const size = Math.hypot(tip.x, tip.y) || 1
      const side = (b.y - a.y) * tip.x - (b.x - a.x) * tip.y < 0 ? -1 : 1
      const push = (side * (narrowest - gap)) / 4 / size
      points[i - reach] = { x: a.x + tip.y * push, y: a.y - tip.x * push }
      points[i + reach] = { x: b.x - tip.y * push, y: b.y + tip.x * push }
    }
  }
}

/** Lets neighbours share the slack or the strain between them. Points that move are replaced. */
export function spaceOut(points: Point[], shortest: number, longest: number, backwards: boolean) {
  const last = points.length - 1
  for (let n = 1; n <= last; n++) {
    const i = backwards ? last + 1 - n : n
    const a = points[i - 1]
    const b = points[i]
    const gap = distance(a, b)
    const wanted = clamp(gap, shortest, longest)
    if (gap === 0 || gap === wanted) continue
    const share = (gap - wanted) / gap / 2
    const dx = (b.x - a.x) * share
    const dy = (b.y - a.y) * share
    points[i - 1] = { x: a.x + dx, y: a.y + dy }
    points[i] = { x: b.x - dx, y: b.y - dy }
  }
}

/** Catmull-Rom curve through every given point. */
export function curveThrough(points: Point[]): Point[] {
  const samplesPerSpan = 24
  const result: Point[] = []
  for (let i = 0; i < points.length - 1; i++) {
    const p1 = points[i]
    const p2 = points[i + 1]
    const p0 = points[i - 1] ?? { x: 2 * p1.x - p2.x, y: 2 * p1.y - p2.y }
    const p3 = points[i + 2] ?? { x: 2 * p2.x - p1.x, y: 2 * p2.y - p1.y }
    const t0 = 0
    const t1 = t0 + Math.sqrt(distance(p0, p1))
    const t2 = t1 + Math.sqrt(distance(p1, p2))
    const t3 = t2 + Math.sqrt(distance(p2, p3))
    for (let s = 0; s < samplesPerSpan; s++) {
      const t = lerp(t1, t2, s / samplesPerSpan)
      const mix = (a: Point, b: Point, ta: number, tb: number): Point => ({
        x: ((tb - t) * a.x + (t - ta) * b.x) / (tb - ta),
        y: ((tb - t) * a.y + (t - ta) * b.y) / (tb - ta),
      })
      const a1 = mix(p0, p1, t0, t1)
      const a2 = mix(p1, p2, t1, t2)
      const a3 = mix(p2, p3, t2, t3)
      const b1 = mix(a1, a2, t0, t2)
      const b2 = mix(a2, a3, t1, t3)
      result.push(mix(b1, b2, t1, t2))
    }
  }
  result.push(points[points.length - 1])
  return result
}

type Turn = 'L' | 'S' | 'R'
type Route = { turns: [Turn, Turn, Turn]; amounts: [number, number, number] }

const wrap = (angle: number) => ((angle % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)

/** Every way to get from one heading to another with arcs of radius 1 and straight lines (Dubins paths). */
function routes(gap: number, a: number, b: number): Route[] {
  const [sa, ca, sb, cb] = [Math.sin(a), Math.cos(a), Math.sin(b), Math.cos(b)]
  const c = Math.cos(a - b)
  const found: Route[] = []
  const add = (turns: Route['turns'], ...amounts: Route['amounts']) => found.push({ turns, amounts })

  const left = Math.atan2(cb - ca, gap + sa - sb)
  add(['L', 'S', 'L'], wrap(left - a), Math.hypot(gap + sa - sb, cb - ca), wrap(b - left))
  const right = Math.atan2(ca - cb, gap - sa + sb)
  add(['R', 'S', 'R'], wrap(a - right), Math.hypot(gap - sa + sb, ca - cb), wrap(right - b))
  const lsr = -2 + gap * gap + 2 * c + 2 * gap * (sa + sb)
  if (lsr >= 0) {
    const p = Math.sqrt(lsr)
    const t = Math.atan2(-ca - cb, gap + sa + sb) - Math.atan2(-2, p)
    add(['L', 'S', 'R'], wrap(t - a), p, wrap(t - b))
  }
  const rsl = -2 + gap * gap + 2 * c - 2 * gap * (sa + sb)
  if (rsl >= 0) {
    const p = Math.sqrt(rsl)
    const t = Math.atan2(ca + cb, gap - sa - sb) - Math.atan2(2, p)
    add(['R', 'S', 'L'], wrap(a - t), p, wrap(b - t))
  }
  const rlr = (6 - gap * gap + 2 * c + 2 * gap * (sa - sb)) / 8
  if (Math.abs(rlr) <= 1) {
    const p = wrap(2 * Math.PI - Math.acos(rlr))
    const t = wrap(a - Math.atan2(ca - cb, gap - sa + sb) + p / 2)
    add(['R', 'L', 'R'], t, p, wrap(a - b - t + p))
  }
  const lrl = (6 - gap * gap + 2 * c + 2 * gap * (sb - sa)) / 8
  if (Math.abs(lrl) <= 1) {
    const p = wrap(2 * Math.PI - Math.acos(lrl))
    const t = wrap(-a - Math.atan2(ca - cb, gap + sa - sb) + p / 2)
    add(['L', 'R', 'L'], t, p, wrap(b - a - t + p))
  }
  return found
}

/**
 * The shortest path without tight turns that leaves `from` along `fromAngle` and arrives at `to`
 * along `toAngle`. Paths that leave the allowed area are used only when there is no other way.
 */
export function connect(from: Point, fromAngle: number, to: Point, toAngle: number, radius: number, isAllowed: (p: Point) => boolean): Point[] {
  const direct = Math.atan2(to.y - from.y, to.x - from.x)
  const candidates = routes(distance(from, to) / radius, wrap(fromAngle - direct), wrap(toAngle - direct)).map(({ turns, amounts }) => {
    const points = [from]
    let { x, y } = from
    let angle = fromAngle
    turns.forEach((turn, i) => {
      const steps = Math.max(1, Math.ceil(amounts[i] / 0.12))
      const amount = amounts[i] / steps
      for (let step = 0; step < steps; step++) {
        const bend = turn === 'S' ? 0 : turn === 'L' ? amount : -amount
        const chord = turn === 'S' ? amount : 2 * Math.sin(amount / 2)
        x += Math.cos(angle + bend / 2) * chord * radius
        y += Math.sin(angle + bend / 2) * chord * radius
        angle += bend
        points.push({ x, y })
      }
    })
    const outside = points.filter((p) => !isAllowed(p)).length
    return { points, cost: amounts[0] + amounts[1] + amounts[2] + outside * 4 }
  })
  return candidates.reduce((best, next) => (next.cost < best.cost ? next : best)).points
}
