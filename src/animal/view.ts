import { WORD_BOX } from './body.ts'
import type { Box } from './dog.ts'
import type { Point } from './geometry.ts'

export type View = { scale: number; origin: Point; bounds: Box }

type Rect = { left: number; top: number; width: number }

export function toWorld({ scale, origin }: Pick<View, 'scale' | 'origin'>, x: number, y: number): Point {
  return { x: (x - origin.x) / scale, y: (y - origin.y) / scale }
}

/** Where the lawn is on screen, or null while the page is too small to have one, such as in a collapsed pane. */
export function fitView(word: Rect, width: number, height: number): View | null {
  if (width < 40 || height < 40 || word.width < 20) return null
  const scale = word.width / (WORD_BOX.right - WORD_BOX.left)
  const origin = { x: word.left - WORD_BOX.left * scale, y: word.top - WORD_BOX.top * scale }
  const corner = toWorld({ scale, origin }, 0, 0)
  const opposite = toWorld({ scale, origin }, width, height)
  return { scale, origin, bounds: { left: corner.x, top: corner.y, right: opposite.x, bottom: opposite.y } }
}
