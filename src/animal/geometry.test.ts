import assert from 'node:assert/strict'
import { test } from 'node:test'
import { connect, distance } from './geometry.ts'

const anywhere = () => true

test('always finds a way, also between points that touch', () => {
  for (let i = 0; i < 20000; i++) {
    const angle = i * 0.7
    const from = { x: (i % 97) * 3.3, y: (i % 89) * -2.7 }
    const reach = [0, 1e-12, 1e-6, 0.5, 40, 300][i % 6]
    const to = { x: from.x + Math.cos(i) * reach, y: from.y + Math.sin(i) * reach }
    const path = connect(from, angle, to, i % 4 ? angle + i * 0.013 : angle, 46, anywhere)
    const end = path[path.length - 1]
    assert.ok(distance(end, to) < 0.01, `case ${i} ended ${distance(end, to)} away`)
    assert.ok(path.length < 400)
  }
})

test('goes around the edge of the lawn when it can', () => {
  const inside = (p: { x: number }) => p.x < 40
  const path = connect({ x: 0, y: 0 }, 0, { x: -100, y: 0 }, Math.PI, 46, inside)
  assert.ok(path.filter((p) => !inside(p)).length < path.length / 2)
})
