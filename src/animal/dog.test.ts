import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BODY_LENGTH, WORD } from './body.ts'
import { Dog } from './dog.ts'
import { distance, pathLength, type Point } from './geometry.ts'

const FRAME = 1 / 60

function run(dog: Dog, seconds: number, everyFrame: () => void = () => {}) {
  for (let i = 0; i < seconds / FRAME; i++) {
    dog.update(FRAME)
    everyFrame()
  }
}

function setUp(options = {}): Dog {
  const dog = new Dog(options)
  dog.text = { left: 190, right: 560, top: 45, bottom: 125 }
  dog.link = { left: 370, right: 470, top: 85, bottom: 125 }
  run(dog, 2)
  return dog
}

function drawLine(dog: Dog, points: Point[]) {
  dog.press(points[0], 0)
  for (const p of points.slice(1)) {
    dog.movePointer(p, true)
    dog.update(FRAME)
  }
  dog.release()
}

function farthestFromWord(dog: Dog): number {
  return Math.max(...dog.nodes.map((node, i) => distance(node, WORD[i])))
}

function assertHealthy(dog: Dog) {
  const { ground, head, thickness } = dog.posed()
  for (const p of [...ground, head.at]) {
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y), 'every part has a position')
    assert.ok(p.x > dog.bounds.left - 60 && p.x < dog.bounds.right + 60, 'stays on the lawn sideways')
    assert.ok(p.y > dog.bounds.top - 60 && p.y < dog.bounds.bottom + 60, 'stays on the lawn lengthwise')
  }
  assert.ok(thickness.every((radius) => radius > 0))
}

const zigzag = Array.from({ length: 80 }, (_, i) => ({ x: -200 + i * 14, y: 260 + 90 * Math.sin(i / 6) }))

test('lies exactly in the word at first', () => {
  const dog = setUp()
  assert.equal(dog.pose, 'name')
  assert.ok(farthestFromWord(dog) < 0.001)
})

test('keeps its length while it walks', () => {
  const dog = setUp()
  drawLine(dog, zigzag)
  run(dog, 3, () => {
    const length = pathLength(dog.nodes)
    assert.ok(Math.abs(length - BODY_LENGTH) < BODY_LENGTH * 0.02, `length was ${length}`)
  })
})

test('lies down in a drawn line, then goes back to the word when nobody plays', () => {
  const dog = setUp()
  drawLine(dog, zigzag)
  run(dog, 3)
  assert.equal(dog.pose, 'drawing')
  assert.ok(dog.arrived)
  assert.ok(distance(dog.nodes[dog.nodes.length - 1], zigzag[zigzag.length - 1]) < 8)
  run(dog, 14)
  assert.equal(dog.pose, 'drawing')
  dog.losePointer()
  run(dog, 16)
  assert.equal(dog.pose, 'name')
  assert.ok(farthestFromWord(dog) < 0.001)
  assert.equal(dog.strokes.length, 0)
})

test('continues a drawing when the next line starts soon after', () => {
  const dog = setUp()
  drawLine(dog, zigzag.slice(0, 30))
  run(dog, 0.3)
  drawLine(dog, zigzag.slice(45))
  assert.equal(dog.strokes.length, 2)
  run(dog, 4)
  assert.ok(distance(dog.nodes[dog.nodes.length - 1], zigzag[zigzag.length - 1]) < 8)
})

test('springs back after a small tug', () => {
  const dog = setUp()
  const grip = WORD[200]
  assert.equal(dog.press(grip, 0), 'dog')
  dog.movePointer({ x: grip.x + 25, y: grip.y + 20 }, true)
  run(dog, 0.3)
  assert.ok(farthestFromWord(dog) > 15)
  dog.release()
  run(dog, 2)
  assert.equal(dog.pose, 'name')
  assert.ok(farthestFromWord(dog) < 0.001)
})

test('can be pulled apart and thrown, and rewrites the word afterwards', () => {
  const dog = setUp()
  dog.press(WORD[300], 0)
  for (let i = 0; i < 90; i++) {
    dog.movePointer({ x: 300 + 500 * Math.sin(i / 7), y: -60 + 300 * Math.cos(i / 5) }, true)
    dog.update(FRAME)
    assertHealthy(dog)
  }
  dog.release()
  run(dog, 14, () => assertHealthy(dog))
  assert.equal(dog.pose, 'name')
  assert.ok(farthestFromWord(dog) < 0.001)
})

test('lies under the link while it is wanted and walks back afterwards', () => {
  const dog = setUp()
  dog.wantLink(true)
  run(dog, 2)
  const below = dog.nodes.filter((p) => p.x > 370 && p.x < 470 && p.y > 125 && p.y < 170)
  assert.ok(below.length > 12)
  const { left, right, top, bottom } = dog.text!
  assert.ok(!dog.nodes.some((p) => p.x > left && p.x < right && p.y > top && p.y < bottom), 'goes around the text')
  dog.wantLink(false)
  run(dog, 4)
  assert.equal(dog.pose, 'name')
  assert.ok(farthestFromWord(dog) < 0.001)
})

test('comes to sleep around a pointer that stays still', () => {
  const dog = setUp()
  const spot = { x: 820, y: -250 }
  dog.movePointer({ x: spot.x - 30, y: spot.y }, true)
  dog.update(FRAME)
  dog.movePointer(spot, true)
  run(dog, 14, () => assertHealthy(dog))
  assert.equal(dog.pose, 'nap')
  assert.ok(dog.asleep)
  assert.ok(dog.nodes.every((p) => distance(p, spot) < 420))
})

test('follows the arrow keys and stays on the lawn', () => {
  const dog = setUp()
  dog.steer(0)
  run(dog, 4, () => assertHealthy(dog))
  assert.equal(dog.pose, 'steered')
  dog.steer(null)
  run(dog, 14)
  assert.equal(dog.pose, 'name')
})

test('changes place at once when motion is reduced', () => {
  const dog = setUp({ calm: true })
  const before = dog.jumps
  drawLine(dog, zigzag)
  assert.ok(dog.arrived)
  assert.equal(dog.jumps, before + 1)
  assert.ok(distance(dog.nodes[dog.nodes.length - 1], zigzag[zigzag.length - 1]) < 8)
  run(dog, 60)
  assert.equal(dog.pose, 'name')
  assert.ok(farthestFromWord(dog) < 0.001)
})

test('gets up again wherever it was dropped, also crumpled in a corner', () => {
  let seed = 11
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  const { left, right, top, bottom } = { left: -61, right: 701, top: -693, bottom: 957 }
  for (let attempt = 0; attempt < 120; attempt++) {
    const dog = new Dog()
    dog.bounds = { left, right, top, bottom }
    run(dog, 0.5)
    const at = { ...WORD[Math.floor(random() * WORD.length)] }
    dog.press(at, 0)
    const speed = { x: 0, y: 0 }
    for (let i = 0; i < 20 + random() * 100; i++) {
      speed.x = speed.x * 0.8 + (random() - 0.5) * 40
      speed.y = speed.y * 0.8 + (random() - 0.5) * 40
      at.x = Math.min(right, Math.max(left, at.x + speed.x))
      at.y = Math.min(bottom, Math.max(top, at.y + speed.y))
      dog.movePointer({ ...at }, true)
      dog.update(FRAME)
    }
    dog.release()
    dog.losePointer()
    run(dog, 16)
    assert.equal(dog.pose, 'name', `attempt ${attempt} never got up`)
    assert.ok(farthestFromWord(dog) < 0.001)
  }
})

test('lets go when the pointer disappears while it is held', () => {
  const dog = setUp()
  dog.press(WORD[200], 0)
  run(dog, 0.2)
  dog.losePointer()
  run(dog, 2)
  dog.release()
  run(dog, 2)
  assert.ok(dog.resting)
  dog.wantLink(true)
  run(dog, 2)
  assert.equal(dog.pose, 'link')
})

test('comes back to the link after steering while the link keeps the focus', () => {
  const dog = setUp()
  dog.wantLink(true)
  run(dog, 2)
  dog.steer(0)
  run(dog, 1)
  dog.steer(null)
  assert.equal(dog.pose, 'steered')
  run(dog, 9)
  assert.equal(dog.pose, 'link')
})

test('never walks or looks around by itself when motion is reduced', () => {
  const dog = setUp({ calm: true })
  const assertNoWalking = (seconds: number) => {
    let before = dog.nodes[0]
    let jumps = dog.jumps
    let yaw = dog.posed().head.yaw
    run(dog, seconds, () => {
      const now = dog.nodes[0]
      assert.ok(distance(before, now) < 0.001 || dog.jumps > jumps, 'moves only by jumping')
      if (dog.jumps === jumps) assert.ok(Math.abs(dog.posed().head.yaw - yaw) < 0.2, 'keeps its head still')
      before = now
      jumps = dog.jumps
      yaw = dog.posed().head.yaw
    })
  }
  const yaw = dog.posed().head.yaw
  assertNoWalking(40)
  assert.ok(Math.abs(dog.posed().head.yaw - yaw) < 0.01)
  dog.wantLink(true)
  assertNoWalking(1)
  dog.wantLink(false)
  assertNoWalking(0.85)
  dog.wantLink(true)
  assertNoWalking(1)
  dog.wantLink(false)
  assertNoWalking(3)
  assert.equal(dog.pose, 'name')
  assert.ok(farthestFromWord(dog) < 0.001)
})

test('looks at the visitor and wags after lying down in every drawing', () => {
  for (let i = 0; i < 30; i++) {
    const dog = setUp()
    drawLine(dog, zigzag.slice(0, 40 + i))
    dog.losePointer()
    let widest = 0
    run(dog, 4, () => {
      if (!dog.arrived) return
      const [tail] = dog.posed().ground
      widest = Math.max(widest, distance(tail, dog.nodes[0]))
    })
    assert.ok(widest > 15, `drawing ${i}: the tail moved ${widest}`)
  }
})

test('comes when called while it is still sliding', () => {
  const dog = setUp()
  const nose = WORD[WORD.length - 1]
  dog.press(nose, 0)
  for (let i = 1; i <= 20; i++) {
    dog.movePointer({ x: nose.x + i * 14, y: nose.y - i * 9 }, true)
    dog.update(FRAME)
  }
  dog.release()
  run(dog, 0.05)
  const whereTheNoseWas = { x: nose.x + 8, y: nose.y + 30 }
  assert.equal(dog.press(whereTheNoseWas, 0), 'grass')
  dog.release()
  dog.losePointer()
  run(dog, 3)
  assert.ok(distance(dog.nodes[dog.nodes.length - 1], whereTheNoseWas) < 50)
})

function narrowestBend(points: Point[]): number {
  return Math.min(...points.slice(5, -5).map((_, i) => distance(points[i], points[i + 10])))
}

test('bends into a loop instead of folding when it is pulled', () => {
  const dog = setUp()
  const from = { ...WORD[270] }
  dog.press(from, 0)
  for (let i = 1; i <= 30; i++) {
    dog.movePointer({ x: from.x - i * 2, y: from.y + i * 12 }, true)
    dog.update(FRAME)
  }
  run(dog, 0.4)
  assert.ok(narrowestBend(dog.nodes) > 30, `was ${narrowestBend(dog.nodes)}`)
})

test('bends into a loop where a drawn line turns back', () => {
  const dog = setUp()
  const there = Array.from({ length: 30 }, (_, i) => ({ x: -200, y: 320 - i * 14 }))
  drawLine(dog, [...there, ...there.slice(0, -1).reverse()])
  run(dog, 3)
  assert.ok(narrowestBend(dog.nodes) > 30, `was ${narrowestBend(dog.nodes)}`)
})

test('comes when called while it is still curling up', () => {
  const dog = setUp()
  dog.movePointer({ x: 780, y: 200 }, true)
  while (dog.pose !== 'nap') dog.update(FRAME)
  run(dog, 0.4)
  assert.ok(!dog.arrived)
  dog.press({ x: -200, y: -200 }, 0)
  dog.release()
  dog.losePointer()
  run(dog, 3)
  assert.ok(distance(dog.nodes[dog.nodes.length - 1], { x: -200, y: -200 }) < 50)
})
