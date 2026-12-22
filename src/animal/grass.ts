import { clamp, distance, type Point } from './geometry.ts'
import type { Box } from './dog.ts'

type Tuft = Point & { size: number; bend: number; speed: number }

const SPREAD = 105
const REACH = 34

export class Grass {
  private tufts: Tuft[] = []

  grow(bounds: Box, text: Box) {
    let seed = 41
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    this.tufts = []
    for (let y = bounds.top + SPREAD / 2; y < bounds.bottom; y += SPREAD) {
      for (let x = bounds.left + SPREAD / 2; x < bounds.right; x += SPREAD) {
        const spot = { x: x + (random() - 0.5) * SPREAD * 0.9, y: y + (random() - 0.5) * SPREAD * 0.9 }
        const size = 7 + random() * 5
        const covered =
          spot.x > text.left - 14 && spot.x < text.right + 14 && spot.y > text.top - 6 && spot.y < text.bottom + 16
        if (random() < 0.62 && !covered) this.tufts.push({ ...spot, size, bend: 0, speed: 0 })
      }
    }
  }

  update(elapsed: number, movers: { at: Point; push: number }[]) {
    const dt = Math.min(elapsed, 1 / 30)
    for (const tuft of this.tufts) {
      let force = 0
      for (const { at, push } of movers) {
        const gap = distance(tuft, at)
        if (gap < REACH) force += push * (1 - gap / REACH)
      }
      tuft.speed += (clamp(force, -60, 60) - tuft.bend * 190 - tuft.speed * 7) * dt
      tuft.bend = clamp(tuft.bend + tuft.speed * dt, -1.1, 1.1)
    }
  }

  paint(ctx: CanvasRenderingContext2D, color: string) {
    ctx.strokeStyle = color
    ctx.lineWidth = 2.6
    ctx.lineCap = 'round'
    ctx.beginPath()
    for (const { x, y, size, bend } of this.tufts) {
      for (const blade of [-1, 0, 1]) {
        const lean = blade * 0.42 + bend
        const height = blade === 0 ? size * 1.35 : size
        ctx.moveTo(x + blade * 3.5, y)
        ctx.lineTo(x + blade * 3.5 + Math.sin(lean) * height, y - Math.cos(lean) * height)
      }
    }
    ctx.stroke()
  }
}
