'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import { BODY_LENGTH, GIRTH, WORD } from './body.ts'
import { Dog, type Box, type Stroke } from './dog.ts'
import { distance, type Point } from './geometry.ts'
import { Grass } from './grass.ts'
import { paintBody, paintFoot, paintHead, paintShadow, type Palette } from './paint.ts'
import { Picture } from './picture.tsx'
import { fitView, toWorld, type View } from './view.ts'
import { Words } from './words.ts'

const TONES = ['pressed', 'shadow', 'blade', 'coat', 'coat-shade', 'dark', 'dark-shade', 'tan', 'tan-shade', 'outline'] as const
const ARROWS: Record<string, [number, number]> = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
}

function readPalette(element: Element): Palette {
  const style = getComputedStyle(element)
  return Object.fromEntries(TONES.map((tone) => [tone, style.getPropertyValue(`--${tone}`).trim()])) as Palette
}

function paintTrail(ctx: CanvasRenderingContext2D, points: Point[], width: number, color: string) {
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.lineCap = ctx.lineJoin = 'round'
  ctx.beginPath()
  for (const p of points) ctx.lineTo(p.x, p.y)
  ctx.stroke()
}

/** The wide part of a line is what the dog can cover with its body. The rest it only walks over. */
function paintStroke(ctx: CanvasRenderingContext2D, stroke: Stroke, color: string) {
  let left = BODY_LENGTH
  let first = stroke.points.length - 1
  while (first > 0 && left > 0) {
    left -= distance(stroke.points[first], stroke.points[first - 1])
    first--
  }
  ctx.globalAlpha = Math.min(1, stroke.fade)
  paintTrail(ctx, stroke.points.slice(first), GIRTH * 1.7, color)
  if (first > 0) paintTrail(ctx, stroke.points.slice(0, first + 1), 5, color)
  ctx.globalAlpha = 1
}

export function Lawn({ children }: { children: ReactNode }) {
  const stageRef = useRef<HTMLElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const stage = stageRef.current!
    const canvas = canvasRef.current!
    const ctx = canvas.getContext('2d')
    const still = stage.querySelector('svg')
    const link = stage.querySelector('a')
    if (!ctx || !still || !link) return

    const stillness = matchMedia('(prefers-reduced-motion: reduce)')
    const dog = new Dog({ calm: stillness.matches })
    const grass = new Grass()
    const words = new Words<HTMLElement>()
    let palette = readPalette(stage)
    let view: View | null = null
    let density = 1
    let pointerOnPage: Point | null = null
    let previousPointer: Point | null = null
    let jumps = 0

    const boxOf = (element: Element, view: View): Box => {
      const rect = element.getBoundingClientRect()
      const a = toWorld(view, rect.left, rect.top)
      const b = toWorld(view, rect.right, rect.bottom)
      return { left: a.x, top: a.y, right: b.x, bottom: b.y }
    }

    const measure = () => {
      const fitted = fitView(still.getBoundingClientRect(), stage.clientWidth, stage.clientHeight)
      view = fitted
      if (!fitted) return
      density = Math.min(devicePixelRatio || 1, 2)
      canvas.width = Math.round(stage.clientWidth * density)
      canvas.height = Math.round(stage.clientHeight * density)
      dog.bounds = fitted.bounds

      const elements = [...stage.querySelectorAll<HTMLElement>('[data-word]')]
      elements.forEach((element) => (element.style.transform = ''))
      const boxes = elements.map((element) => ({ element, box: boxOf(element, fitted) }))
      words.place(boxes)
      dog.link = boxOf(link, fitted)
      dog.text = {
        left: Math.min(...boxes.map(({ box }) => box.left)),
        right: Math.max(...boxes.map(({ box }) => box.right)),
        top: Math.min(...boxes.map(({ box }) => box.top)),
        bottom: Math.max(...boxes.map(({ box }) => box.bottom)),
      }
      grass.grow(dog.bounds, dog.text)
      paint(fitted)
    }

    const linkIsBusy = ({ left, right, top, bottom }: Box, scale: number) => {
      if (link.matches(':hover, :focus-visible') || dog.pose === 'link') return true
      if (!pointerOnPage) return false
      const x = Math.max(left - pointerOnPage.x, 0, pointerOnPage.x - right)
      const y = Math.max(top - pointerOnPage.y, 0, pointerOnPage.y - bottom)
      return Math.hypot(x, y) * scale < 110
    }

    const paint = ({ scale, origin }: View) => {
      const { ground, raised, thickness, head, feet, lift } = dog.posed()
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.setTransform(scale * density, 0, 0, scale * density, origin.x * density, origin.y * density)
      ctx.globalCompositeOperation = 'source-over'
      for (const foot of feet) paintFoot(ctx, foot, palette)
      paintBody(ctx, raised, thickness, palette)
      paintHead(ctx, head, palette)

      // Everything on the ground goes behind what is already there, from top to bottom.
      ctx.globalCompositeOperation = 'destination-over'
      paintShadow(ctx, ground, thickness, lift, palette)
      grass.paint(ctx, palette.blade)
      for (const stroke of dog.strokes) paintStroke(ctx, stroke, palette.pressed)
      paintTrail(ctx, WORD, GIRTH * 1.7, palette.pressed)
      ctx.globalCompositeOperation = 'source-over'
    }

    let frame = 0
    let last = performance.now()
    let odd = false
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick)
      odd = !odd
      if (!view) return
      if (dog.resting && odd) return
      const elapsed = Math.min((now - last) / 1000, 0.1)
      last = now
      dog.update(elapsed)
      const body = dog.nodes
      const movers = dog.resting ? [] : body.filter((_, i) => i % 12 === 0).map((at) => ({ at, push: Math.sin(now / 60 + at.x) * 40 }))
      if (pointerOnPage && previousPointer) {
        movers.push({ at: pointerOnPage, push: (pointerOnPage.x - previousPointer.x) * 9 })
      }
      previousPointer = pointerOnPage
      if (!dog.calm) grass.update(elapsed, movers)
      words.update(elapsed, body, dog.bounds, view.scale, (element, box) => element.contains(link) && linkIsBusy(box, view!.scale))
      if (jumps !== dog.jumps) {
        jumps = dog.jumps
        canvas.animate([{ opacity: 0 }, { opacity: 1 }], 200)
      }
      paint(view)
    }

    const hover = (event: PointerEvent) => {
      if (!view || !event.isPrimary) return
      const missedRelease = event.pointerType === 'mouse' && event.buttons === 0 && stage.hasPointerCapture(event.pointerId)
      if (missedRelease) release(event)
      if (event.pointerType === 'mouse') pointerOnPage = toWorld(view, event.clientX, event.clientY)
      for (const sample of event.getCoalescedEvents?.() ?? [event]) {
        dog.movePointer(toWorld(view, sample.clientX, sample.clientY), event.pointerType === 'mouse')
      }
      if (event.buttons === 0) {
        const over = dog.nodeUnder(toWorld(view, event.clientX, event.clientY), 4) !== null
        stage.dataset.cursor = over ? 'dog' : ''
      }
    }
    const press = (event: PointerEvent) => {
      if (!view || event.button !== 0 || event.ctrlKey || !event.isPrimary || link.contains(event.target as Node)) return
      stage.setPointerCapture(event.pointerId)
      const slop = (event.pointerType === 'mouse' ? 6 : 16) / view.scale
      const target = dog.press(toWorld(view, event.clientX, event.clientY), slop)
      stage.dataset.cursor = target === 'dog' ? 'holding' : ''
    }
    const release = (event: PointerEvent) => {
      if (!event.isPrimary) return
      dog.release()
      stage.dataset.cursor = ''
      if (event.pointerType !== 'mouse') dog.losePointer()
    }
    const leave = (event: PointerEvent) => {
      if (!event.isPrimary) return
      pointerOnPage = null
      dog.losePointer()
    }

    const wantLink = () => {
      if (view) dog.link = boxOf(link, view)
      dog.wantLink(link.matches(':hover, :focus-visible'))
    }
    const pressed = new Set<string>()
    const steer = (event: KeyboardEvent) => {
      // macOS sends no keyup for keys that are released while Command is down.
      if (event.key === 'Meta') return letGo()
      if (!(event.key in ARROWS)) return
      if (event.type === 'keydown') {
        if (event.metaKey || event.ctrlKey || event.altKey) return
        event.preventDefault()
        pressed.add(event.key)
      } else pressed.delete(event.key)
      const x = [...pressed].reduce((sum, key) => sum + ARROWS[key][0], 0)
      const y = [...pressed].reduce((sum, key) => sum + ARROWS[key][1], 0)
      dog.steer(x || y ? Math.atan2(y, x) : null, event.shiftKey)
    }
    const letGo = () => {
      pressed.clear()
      dog.steer(null)
    }
    const recolor = () => (palette = readPalette(stage))
    const night = matchMedia('(prefers-color-scheme: dark)')
    const stopping = new AbortController()
    const { signal } = stopping

    stage.addEventListener('pointermove', hover, { signal })
    stage.addEventListener('pointerdown', press, { signal })
    stage.addEventListener('pointerup', release, { signal })
    stage.addEventListener('pointercancel', release, { signal })
    stage.addEventListener('pointerleave', leave, { signal })
    stage.addEventListener('contextmenu', (event) => {
      const longPress = (event as PointerEvent).pointerType === 'touch'
      if (longPress && !link.contains(event.target as Node)) event.preventDefault()
    }, { signal })
    for (const type of ['pointerenter', 'pointerleave', 'focus', 'blur']) link.addEventListener(type, wantLink, { signal })
    addEventListener('keydown', steer, { signal })
    addEventListener('keyup', steer, { signal })
    addEventListener('blur', letGo, { signal })
    night.addEventListener('change', recolor, { signal })
    stillness.addEventListener('change', () => (dog.calm = stillness.matches), { signal })
    const observer = new ResizeObserver(measure)
    observer.observe(stage)
    document.fonts.ready.then(() => !signal.aborted && measure())

    measure()
    stage.dataset.awake = ''
    frame = requestAnimationFrame(tick)

    return () => {
      stopping.abort()
      observer.disconnect()
      cancelAnimationFrame(frame)
      delete stage.dataset.awake
    }
  }, [])

  return (
    <main ref={stageRef} className="lawn">
      <Picture />
      <canvas ref={canvasRef} aria-hidden="true" />
      {children}
    </main>
  )
}
