import { GIRTH, SPACING } from './body.ts'
import { approach, clamp, type Point } from './geometry.ts'
import type { Box } from './dog.ts'

type Word<E> = { element: E; box: Box; offset: Point; target: Point }
type Line<E> = { words: Word<E>[]; top: number; bottom: number; rise: number; split: number }
type Layout = { rise: number; split: number; shifts: number[]; cost: number }

const CLEARANCE = GIRTH + 5
const RISES = Array.from({ length: 45 }, (_, i) => (i - 22) * 20)
/** Keeps words from switching between two places that are about equally good. */
const RELUCTANCE = 40

/**
 * The printed words step aside for the dog and come back when it has passed.
 *
 * They stay readable: lines keep their order, and within a line some words move left and the rest
 * move right, so no word ever passes another.
 */
export class Words<E extends { style: { transform: string } }> {
  private lines: Line<E>[] = []

  place(entries: { element: E; box: Box }[]) {
    this.lines = []
    for (const { element, box } of entries) {
      const word = { element, box, offset: { x: 0, y: 0 }, target: { x: 0, y: 0 } }
      const line = this.lines[this.lines.length - 1]
      if (line && box.top < (line.top + line.bottom) / 2) line.words.push(word)
      else this.lines.push({ words: [word], top: box.top, bottom: box.bottom, rise: 0, split: 0 })
    }
  }

  update(elapsed: number, body: Point[], bounds: Box, scale: number, staysPut: (element: E, box: Box) => boolean) {
    this.arrange(body, { ...bounds, bottom: bounds.bottom - 22 / scale }, staysPut)
    for (const { element, offset, target } of this.lines.flatMap((line) => line.words)) {
      const leaving = Math.hypot(target.x, target.y) > Math.hypot(offset.x, offset.y)
      offset.x = approach(offset.x, target.x, leaving ? 24 : 8, elapsed)
      offset.y = approach(offset.y, target.y, leaving ? 24 : 8, elapsed)
      const x = offset.x * scale
      const y = offset.y * scale
      const still = Math.abs(x) < 0.05 && Math.abs(y) < 0.05
      const tilt = clamp(offset.x * 0.05, -5, 5)
      element.style.transform = still ? '' : `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) rotate(${tilt.toFixed(2)}deg)`
    }
  }

  private arrange(body: Point[], bounds: Box, staysPut: (element: E, box: Box) => boolean) {
    type Step = Layout & { total: number; above: Step | null }
    let steps: Step[] = []
    for (const line of this.lines) {
      const pinned = line.words.map(({ element, box, offset }) =>
        staysPut(element, { left: box.left + offset.x, right: box.right + offset.x, top: box.top + offset.y, bottom: box.bottom + offset.y }),
      )
      const layouts = (pinned.includes(true) ? [line.rise] : RISES).flatMap((rise) => layOut(line, rise, pinned, body, bounds))
      const next: Step[] = []
      for (const layout of layouts) {
        let above: Step | null = null
        for (const step of steps) {
          if (step.rise <= layout.rise + 8 && (!above || step.total < above.total)) above = step
        }
        if (above || line === this.lines[0]) next.push({ ...layout, above, total: layout.cost + (above?.total ?? 0) })
      }
      steps = next
    }
    if (steps.length === 0) return
    let best: Step | null = steps.reduce((a, b) => (b.total < a.total ? b : a))
    for (let i = this.lines.length - 1; best; i--) {
      const { rise, split, shifts }: Step = best
      Object.assign(this.lines[i], { rise, split })
      this.lines[i].words.forEach((word, w) => (word.target = { x: shifts[w], y: rise }))
      best = best.above
    }
  }
}

/** All ways to fit a line at one height: the words before `split` give way to the left, the others to the right. */
function layOut(line: Line<unknown>, rise: number, pinned: boolean[], body: Point[], bounds: Box): Layout[] {
  const { words } = line
  const top = line.top + rise + 4
  const bottom = line.bottom + rise - 4
  if (rise !== 0 && (top < bounds.top || bottom > bounds.bottom)) return []

  const taken: [number, number][] = []
  for (let i = 0; i < body.length; i += Math.round(GIRTH / SPACING)) {
    const { x, y } = body[i]
    const above = Math.abs(y - clamp(y, top, bottom))
    if (above >= CLEARANCE) continue
    const reach = Math.sqrt(CLEARANCE * CLEARANCE - above * above)
    taken.push([x - reach, x + reach])
  }
  taken.sort((a, b) => a[0] - b[0])
  const blocked: [number, number][] = []
  for (const [from, to] of taken) {
    const last = blocked[blocked.length - 1]
    if (last && from <= last[1]) last[1] = Math.max(last[1], to)
    else blocked.push([from, to])
  }

  const layouts: Layout[] = []
  for (let split = 0; split <= words.length; split++) {
    const lefts: number[] = []
    const gapAfter = (w: number) => words[w + 1].box.left - words[w].box.right
    for (let w = split; w < words.length; w++) {
      const { box, target } = words[w]
      const width = box.right - box.left
      let left = w > split ? Math.max(box.left, lefts[w - 1] + words[w - 1].box.right - words[w - 1].box.left + gapAfter(w - 1)) : box.left
      for (const [from, to] of blocked) if (left < to && left + width > from) left = to
      lefts[w] = pinned[w] ? box.left + target.x : left
    }
    for (let w = split - 1; w >= 0; w--) {
      const { box, target } = words[w]
      const width = box.right - box.left
      let left = w < words.length - 1 ? Math.min(box.left, lefts[w + 1] - gapAfter(w) - width) : box.left
      for (let b = blocked.length - 1; b >= 0; b--) if (left < blocked[b][1] && left + width > blocked[b][0]) left = blocked[b][0] - width
      lefts[w] = pinned[w] ? box.left + target.x : left
    }
    const shifts = lefts.map((left, w) => left - words[w].box.left)
    const outside = lefts.some((left, w) => shifts[w] !== 0 && (left < bounds.left + 6 || left + words[w].box.right - words[w].box.left > bounds.right - 6))
    if (outside) continue
    const distance = shifts.reduce((sum, shift) => sum + Math.abs(shift) + Math.abs(rise), 0)
    const changes = distance > 0 && (rise !== line.rise || split !== line.split)
    layouts.push({ rise, split, shifts, cost: distance + (changes ? RELUCTANCE : 0) })
  }
  return layouts
}
