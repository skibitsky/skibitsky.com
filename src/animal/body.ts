import { clamp, curveThrough, lerp, openBends, resample, smooth, type Point } from './geometry.ts'

/** Distance between two neighbouring points of the body, in world units. */
export const SPACING = 6
export const GIRTH = 15
/** The tightest bend of the body. */
export const BEND_RADIUS = 22
const OUTLINE = 2.6
/** Coat markings reach a little under the outline, so that no white shows between them. */
const TUCK = 1
const CHUNK = 8

/** The word is 620 units wide. The baseline is y = 0 and y grows downwards. */
export const WORD_BOX = { left: 0, right: 640, top: -315, bottom: 200 }

const WORD_KNOTS: Point[] = [
  [112, -122], [76, -136], [34, -114], [12, -62], [30, -12], [70, -4], [104, -36], [117, -88],
  [137, -115], [156, -90], [154, 0], [143, 84], [112, 154], [68, 180], [30, 156], [36, 102], [98, 42], [172, -22],
  [232, -110], [270, -214], [270, -284], [240, -304], [212, -256], [203, -150], [206, -50], [236, -5], [284, -20],
  [340, -68], [364, -108], [338, -138], [302, -116], [289, -58], [312, -8], [360, -8],
  [416, -74], [464, -178], [486, -268], [464, -306], [432, -270], [416, -170], [416, -60], [446, -5], [496, -8],
  [532, -50], [530, -98], [500, -124], [472, -106], [482, -80], [524, -76], [572, -94], [616, -128],
].map(([x, y]) => ({ x, y }))

function writeWord(): Point[] {
  const points = resample(smooth(resample(curveThrough(WORD_KNOTS), 4), 10), SPACING)
  for (let pass = 0; pass < 200; pass++) openBends(points, SPACING, BEND_RADIUS + 1)
  return resample(smooth(points, 2), SPACING)
}

export const WORD: Point[] = writeWord()
export const BODY_LENGTH = (WORD.length - 1) * SPACING

type Fur = 'coat' | 'dark' | 'tan'
export type Tone = Fur | `${Fur}-shade` | 'outline'
/** `points` go along one side of the body and back along the other, or all the way around a circle. */
export type Shape = { tone: Tone; points: Point[]; round?: boolean }

type Patch = { from: number; to: number; middle: number; reach: number; tone: 'dark' | 'tan' }

/** Coat markings, placed by their distance from the tail. */
const PATCHES: Patch[] = [
  { from: -20, to: 92, middle: 0, reach: 3, tone: 'dark' },
  { from: 250, to: 356, middle: -0.7, reach: 1.1, tone: 'tan' },
  { from: 520, to: 590, middle: 0.8, reach: 0.9, tone: 'dark' },
  { from: 760, to: 930, middle: 0.3, reach: 1.6, tone: 'dark' },
  { from: 1080, to: 1150, middle: -0.8, reach: 0.9, tone: 'tan' },
  { from: 1330, to: 1450, middle: 0.7, reach: 1.2, tone: 'tan' },
  { from: 1590, to: 1650, middle: -0.6, reach: 0.8, tone: 'dark' },
  { from: 1820, to: 1990, middle: -0.2, reach: 1.7, tone: 'dark' },
  { from: 2190, to: 2270, middle: 0.8, reach: 1, tone: 'tan' },
  { from: 2440, to: 2560, middle: -0.7, reach: 1.2, tone: 'dark' },
  { from: 2690, to: 2780, middle: 0.6, reach: 1.1, tone: 'tan' },
]

/** How much of the body's width a shape covers, from -1 on its left side to 1 on its right side. */
type Span = [number, number]

const LIGHT_AWAY = { x: 0.45, y: 0.89 }

export function radiusAt(fromTail: number, length: number): number {
  const taper = clamp(fromTail / 250, 0, 1)
  const tail = lerp(5.5, GIRTH, taper * taper * (3 - 2 * taper))
  const bump = (centre: number, width: number) => Math.exp(-(((fromTail - centre) / width) ** 2))
  return tail + 1.6 * bump(300, 70) + 1.4 * bump(length - 170, 70) - 1.5 * bump(length - 30, 45)
}

export function normals(nodes: Point[]): Point[] {
  let previous = { x: 0, y: 1 }
  return nodes.map((_, i) => {
    const a = nodes[Math.max(0, i - 1)]
    const b = nodes[Math.min(nodes.length - 1, i + 1)]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const size = Math.hypot(dx, dy)
    if (size > 0.01) previous = { x: -dy / size, y: dx / size }
    return previous
  })
}

function range(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, i) => from + i)
}

function circle(centre: Point, radius: number): Point[] {
  return Array.from({ length: 20 }, (_, i) => {
    const angle = (i / 20) * Math.PI * 2
    return { x: centre.x + Math.cos(angle) * radius, y: centre.y + Math.sin(angle) * radius }
  })
}

/** `shadow` falls on older parts of the body. It does not overlap the next one, which would show as a darker spot. */
type Chunk = { shadow: Shape; outline: Shape[]; inside: Shape[] }

/**
 * Flat shapes for the whole body, ordered from tail to head so that newer parts lie on top.
 * The outline of a chunk also covers the end of the chunk before it, which hides the joint.
 * Paint the inside of that earlier chunk again before the inside of the new one.
 */
export function bodyChunks(nodes: Point[], thickness: number[]): Chunk[] {
  const last = nodes.length - 1
  const sideways = normals(nodes)
  const at = (position: number, across: number, extra: number): Point => {
    const i = Math.min(Math.floor(position), last - 1)
    const between = position - i
    const reach = across * (lerp(thickness[i], thickness[i + 1], between) + extra)
    return {
      x: lerp(nodes[i].x, nodes[i + 1].x, between) + lerp(sideways[i].x, sideways[i + 1].x, between) * reach,
      y: lerp(nodes[i].y, nodes[i + 1].y, between) + lerp(sideways[i].y, sideways[i + 1].y, between) * reach,
    }
  }
  const strip = (positions: number[], edges: (position: number) => Span, extra = 0): Point[] => {
    const spans = positions.map(edges)
    const left = positions.map((position, i) => at(position, spans[i][0], extra))
    const right = positions.map((position, i) => at(position, spans[i][1], extra))
    return left.concat(right.reverse())
  }
  const sharp = Math.cos((SPACING * 2) / GIRTH)
  const turnsSharply = (i: number) =>
    i === 0 || i === last || sideways[i - 1].x * sideways[i + 1].x + sideways[i - 1].y * sideways[i + 1].y < sharp
  const whole = (): Span => [-1, 1]
  /** The part of the body's width that is turned away from the light. */
  const shaded = (position: number): Span => {
    const { x, y } = sideways[Math.round(position)]
    const facing = x * LIGHT_AWAY.x + y * LIGHT_AWAY.y
    const edge = 1 - 0.7 * Math.abs(facing)
    return facing < 0 ? [-1, -edge] : [edge, 1]
  }

  const shades = (fur: Fur, positions: number[], span: (position: number) => Span, extra = 0): Shape[] => {
    const runs: number[][] = []
    let side = 0
    for (const position of positions) {
      const next = shaded(position)[0] < 0 ? -1 : 1
      if (next === side) runs[runs.length - 1].push(position)
      else runs.push([position])
      side = next
    }
    return runs
      .filter((run) => run.length > 1)
      .map((run) => ({
        tone: `${fur}-shade` as const,
        points: strip(run, (position) => {
          const [a, b] = span(position)
          const [c, d] = shaded(position)
          const low = clamp(c, a, b)
          return [low, clamp(d, low, b)]
        }, extra),
      }))
  }

  const chunks: Chunk[] = []
  for (let start = 0; start < last; start += CHUNK) {
    const end = Math.min(last, start + CHUNK)
    const full = range(start, end)
    const overlapping = range(Math.max(0, start - 2), end)
    const outline: Shape[] = [{ tone: 'outline', points: strip(overlapping, whole, OUTLINE) }]
    const inside: Shape[] = [{ tone: 'coat', points: strip(overlapping, whole) }]
    for (const i of full) {
      if (!turnsSharply(i)) continue
      outline.push({ tone: 'outline', points: circle(nodes[i], thickness[i] + OUTLINE), round: true })
      inside.push({ tone: i === 0 ? 'dark' : 'coat', points: circle(nodes[i], thickness[i]), round: true })
    }
    inside.push(...shades('coat', range(Math.max(0, start - 4), end), whole))

    for (const patch of PATCHES) {
      const middle = (patch.from + patch.to) / 2 / SPACING
      const half = (patch.to - patch.from) / 2 / SPACING
      const from = Math.max(0, start - 6)
      const positions = Array.from({ length: 25 }, (_, i) => middle - half * Math.cos((i / 24) * Math.PI))
        .map((position) => clamp(position, from, end))
        .filter((position, i, all) => position !== all[i - 1] && Math.abs(position - middle) <= half + 0.001)
      if (positions.length < 2) continue
      const span = (position: number): Span => {
        const t = clamp((position - middle) / half, -1, 1)
        const reach = patch.reach * Math.sqrt(1 - t * t)
        return [clamp(patch.middle - reach, -1, 1), clamp(patch.middle + reach, -1, 1)]
      }
      inside.push({ tone: patch.tone, points: strip(positions, span, TUCK) })
      inside.push(...shades(patch.tone, positions, span, TUCK))
    }
    const shadow: Shape = { tone: 'outline', points: strip(range(Math.max(0, start - 1), end), whole, OUTLINE) }
    chunks.push({ shadow, outline, inside })
  }
  return chunks
}
