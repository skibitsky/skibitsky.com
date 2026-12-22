import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fitView, toWorld } from './view.ts'

test('has no lawn while the page has no size', () => {
  assert.equal(fitView({ left: 0, top: 200, width: 0 }, 0, 800), null)
  assert.equal(fitView({ left: 600, top: 0, width: 0 }, 1200, 0), null)
  assert.equal(fitView({ left: 1, top: 200, width: 2 }, 4, 800), null)
})

test('maps the corners of the page to the bounds of the lawn', () => {
  const view = fitView({ left: 300, top: 150, width: 640 }, 1400, 900)!
  assert.deepEqual(toWorld(view, 0, 0), { x: view.bounds.left, y: view.bounds.top })
  assert.deepEqual(toWorld(view, 1400, 900), { x: view.bounds.right, y: view.bounds.bottom })
  assert.ok(Object.values(view.bounds).every(Number.isFinite))
})
