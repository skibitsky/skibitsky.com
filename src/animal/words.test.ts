import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GIRTH } from './body.ts'
import type { Point } from './geometry.ts'
import { Words } from './words.ts'

const bounds = { left: -100, right: 740, top: -500, bottom: 500 }
const home = [
  { left: 190, right: 215, top: 40, bottom: 80 },
  { left: 225, right: 305, top: 40, bottom: 80 },
  { left: 315, right: 400, top: 40, bottom: 80 },
  { left: 190, right: 240, top: 80, bottom: 120 },
  { left: 250, right: 300, top: 80, bottom: 120 },
  { left: 310, right: 410, top: 80, bottom: 120 },
]
const LAST_WORD = 5

function settle(body: Point[], staysPut = false) {
  const elements = home.map(() => ({ style: { transform: '' } }))
  const words = new Words<(typeof elements)[number]>()
  words.place(home.map((box, i) => ({ element: elements[i], box })))
  for (let i = 0; i < 240; i++) words.update(1 / 60, body, bounds, 1, (element) => staysPut && element === elements[LAST_WORD])
  return elements.map(({ style }, i) => {
    const [x, y] = (style.transform.match(/-?[\d.]+(?=px)/g) ?? ['0', '0']).map(Number)
    const { left, right, top, bottom } = home[i]
    return { left: left + x, right: right + x, top: top + y, bottom: bottom + y }
  })
}

function line(from: Point, to: Point): Point[] {
  return Array.from({ length: 200 }, (_, i) => ({ x: from.x + ((to.x - from.x) * i) / 199, y: from.y + ((to.y - from.y) * i) / 199 }))
}

const bodies = {
  'from top to bottom': line({ x: 270, y: -300 }, { x: 260, y: 400 }),
  'from side to side': line({ x: -80, y: 70 }, { x: 720, y: 90 }),
  slanted: line({ x: -50, y: 300 }, { x: 600, y: -150 }),
  'twice from top to bottom': [...line({ x: 220, y: -300 }, { x: 220, y: 400 }), ...line({ x: 360, y: 400 }, { x: 360, y: -300 })],
}

for (const [name, body] of Object.entries(bodies)) {
  test(`words stay in reading order beside a body that lies ${name}`, () => {
    const boxes = settle(body)
    for (const [i, box] of boxes.entries()) {
      const next = boxes[i + 1]
      if (next && i !== 2) assert.ok(next.left >= box.right - 1 && Math.abs(next.top - box.top) < 1, `word ${i} and the next one`)
      const covered = body.some((p) => p.x > box.left - GIRTH && p.x < box.right + GIRTH && p.y > box.top + 4 && p.y < box.bottom - 4)
      assert.ok(!covered, `word ${i} is covered`)
      assert.ok(box.left >= bounds.left && box.right <= bounds.right)
    }
    assert.ok(boxes[3].top >= boxes[2].bottom - 12, 'the second line stays below the first')
  })
}

test('words go home when the body is gone', () => {
  assert.deepEqual(settle([{ x: -90, y: -400 }]), home)
})

test('a word that must stay put does not move', () => {
  assert.deepEqual(settle(bodies.slanted, true)[LAST_WORD], home[LAST_WORD])
})
