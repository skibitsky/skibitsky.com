import { BEND_RADIUS, BODY_LENGTH, GIRTH, normals, radiusAt, SPACING, WORD } from './body.ts'
import { approach, clamp, connect, distance, lerp, openBends, smooth, spaceOut, type Point } from './geometry.ts'
import type { Foot, Head } from './paint.ts'

export type Box = { left: number; right: number; top: number; bottom: number }
export type Pose = 'name' | 'drawing' | 'link' | 'nap' | 'steered'
export type Stroke = { points: Point[]; length: number; live: boolean; fade: number }

const NODES = WORD.length
const LAST = NODES - 1
const STEP = 1 / 120
const LONG_AGO = -1000

const CYCLE = 120
const STANCE = 0.6
const LEG_PAIRS = Array.from({ length: 8 }, (_, i) => lerp(70, BODY_LENGTH - 290, i / 7))

const PACE = {
  name: { speed: 1000, acceleration: 2200 },
  drawing: { speed: 1900, acceleration: 7000 },
  link: { speed: 1300, acceleration: 5200 },
  nap: { speed: 620, acceleration: 1500 },
  steered: { speed: 460, acceleration: 4000 },
} satisfies Record<Pose, { speed: number; acceleration: number }>

const TURN_RADIUS = 46
const BRUSH_STRING = 9
const TAP_LENGTH = 14
const LOOSE_AFTER = 55
const FRICTION = 1700
const FASTEST_SLIDE = 1700

const DELAY = {
  joinStrokes: 1.4,
  leaveDrawing: 20,
  leaveNap: 75,
  leaveSteering: 4,
  leaveLink: 0.8,
  firstRewrite: 9,
  nextRewrite: 50,
  nap: 4,
  napUnderFinger: 0.9,
}

function headingOf(a: Point, b: Point): number {
  return Math.atan2(b.y - a.y, b.x - a.x)
}

function turnTowards(angle: number, target: number, amount: number): number {
  const difference = Math.atan2(Math.sin(target - angle), Math.cos(target - angle))
  return angle + difference * amount
}

/**
 * A dog that is exactly as long as the word it lies in.
 *
 * It lives on a track, a list of evenly spaced points. The body always covers the last stretch of
 * the track behind the head, so every part of it passes where the head has been. Everything it does
 * is a path added to the end of the track. While someone holds it, the body is a rope instead, and
 * the shape of that rope becomes the new track when it gets up.
 */
export class Dog {
  bounds: Box = { left: -400, right: 1040, top: -500, bottom: 400 }
  text: Box | null = null
  link: Box | null = null
  /** Changes place at once instead of walking, and does nothing by itself. */
  calm: boolean

  pose: Pose = 'name'
  strokes: Stroke[] = []
  /** Counts how often the dog changed place without walking there, which only happens when calm. */
  jumps = 0

  private track: Point[] = WORD.slice()
  private at = LAST
  private goal = LAST
  private speed = 0
  private travelled = 0
  private nameEnd: number | null = LAST

  private rope: { points: Point[]; velocity: Point[]; home: Point[]; loose: boolean; still: number } | null = null
  private held: { node: number; since: number } | null = null

  private pointer: { at: Point; speed: number; movedAt: number; hovering: boolean } | null = null
  private pressedAt: number | null = null
  private brush: Point | null = null
  private linkWanted = false
  private linkLeftAt = LONG_AGO
  private steering: { angle: number | null; heading: number; fast: boolean } | null = null
  private napRefused = false

  private time = 0
  private debt = 0
  private touchedAt = 0
  private touchedEver = false
  private restingSince = 0
  private lastStrokeEnd = LONG_AGO
  private waitUntil = 0
  private shakeAt = LONG_AGO
  private sniffAt = LONG_AGO
  private hideUntil = 1
  private frightened = false
  private nerve = 1
  private blinkAt = 2.4
  private seed = 7

  private legs = 0
  private out = 0
  private yaw = 0.2
  private eyes = 0
  private ears = 0
  private earSpeed = 0
  private wag = 0
  private sniff = 0
  private lean: Point = { x: 0, y: 0 }

  constructor({ calm = false } = {}) {
    this.calm = calm
    if (calm) {
      this.hideUntil = 0
      this.out = 1
      this.eyes = 1
    }
  }

  // What the visitor does

  movePointer(at: Point, hovering: boolean) {
    const before = this.pointer
    const elapsed = before ? Math.max(this.time - before.movedAt, STEP) : 1
    const moved = before ? distance(before.at, at) : 0
    if (before && moved < 1.5) return
    const speed = before ? lerp(before.speed, moved / elapsed, 0.5) : 0
    this.pointer = { at, speed, movedAt: this.time, hovering }
    this.napRefused = false
    this.frighten()
    if (this.brush) this.draw(at)
  }

  losePointer() {
    if (!this.held && !this.brush) this.pointer = null
  }

  /** Takes hold of the dog when it is under the pointer, or starts a line on the grass. */
  press(at: Point, slop: number): 'dog' | 'grass' {
    this.touch()
    this.pointer = { at, speed: 0, movedAt: this.time, hovering: this.pointer?.hovering ?? false }
    const node = this.nodeUnder(at, slop)
    if (node !== null) {
      this.grab(node)
      return 'dog'
    }
    this.brush = at
    this.pressedAt = this.time
    if (!this.calm) this.earSpeed -= 16
    this.strokes.push({ points: [at], length: 0, live: true, fade: 1 })
    return 'grass'
  }

  release() {
    this.touch()
    this.pressedAt = null
    this.held = null
    if (this.rope) this.rope.still = 0
    const stroke = this.liveStroke()
    if (!stroke) return
    stroke.live = false
    this.brush = null
    this.lastStrokeEnd = this.time
    if (stroke.length < TAP_LENGTH) {
      this.strokes.pop()
      this.comeTo(stroke.points[0])
    } else if (this.pointer) {
      const end = this.pointer.at
      stroke.points.push(end)
      this.extend([end])
      this.goal = this.track.length - 1
      if (this.calm) this.jump()
    }
  }

  wantLink(wanted: boolean) {
    if (wanted === this.linkWanted) return
    this.linkWanted = wanted
    if (wanted) this.underline()
    else this.linkLeftAt = this.time
  }

  steer(angle: number | null, fast = false) {
    if (angle !== null) {
      this.touch()
      this.layDownRope()
      if (this.pose !== 'steered') {
        this.cutAhead()
        this.pose = 'steered'
        this.nameEnd = null
      }
      const heading = this.steering?.heading ?? this.headingAt(this.track.length - 1)
      this.steering = { angle, heading, fast }
    } else if (this.steering) {
      this.steering.angle = null
    }
  }

  nodeUnder(at: Point, slop: number): number | null {
    const { nodes } = this
    let best: number | null = null
    let nearest = Infinity
    nodes.forEach((node, i) => {
      const reach = i > LAST - 8 ? 26 : GIRTH
      const gap = distance(node, at) - reach
      if (gap < nearest) {
        nearest = gap
        best = i
      }
    })
    return nearest <= slop ? best : null
  }

  // What the dog looks like

  get nodes(): Point[] {
    if (this.rope) return this.rope.points
    const first = this.at - LAST
    return Array.from({ length: NODES }, (_, i) => this.onTrack(first + i))
  }

  get arrived(): boolean {
    return !this.rope && Math.abs(this.goal - this.at) < 0.01
  }

  get asleep(): boolean {
    return this.pose === 'nap' && this.arrived && this.time - this.restingSince > 1
  }

  get resting(): boolean {
    return this.arrived && this.legs < 0.01 && !this.brush
  }

  /** The body as it should be painted, with every movement that does not change where it lies. */
  posed(): { ground: Point[]; raised: Point[]; thickness: number[]; head: Head; feet: Foot[]; lift: number } {
    const nodes = smooth(this.nodes, 6)
    const sideways = normals(nodes)
    const sinceShake = this.time - this.shakeAt
    const shake = this.calm || sinceShake > 0.9 ? 0 : Math.sin((sinceShake / 0.9) * Math.PI) * 6
    const tremble = this.frightened && this.time < this.hideUntil ? 0.8 : 0
    const breath = this.calm ? 0 : this.asleep ? 0.075 : 0.03
    const breathing = this.asleep ? 1.9 : 2.6
    const stride = (this.travelled / CYCLE) * Math.PI * 2

    const ground: Point[] = []
    const raised: Point[] = []
    const thickness: number[] = []
    const lift = this.legs * 11
    for (let i = 0; i < NODES; i++) {
      const fromTail = i * SPACING
      const fromHead = BODY_LENGTH - fromTail
      const tail = clamp(1 - fromTail / 210, 0, 1)
      const neck = clamp(1 - fromHead / 130, 0, 1)
      const sway =
        this.wag * tail * tail * 30 * Math.sin(this.time * 17 - tail * 1.6) +
        shake * Math.sin(sinceShake * 46 + fromHead / 24) +
        tremble * Math.sin(this.time * 70 + fromHead / 9)
      const x = nodes[i].x + sideways[i].x * sway + this.lean.x * neck * neck
      const y = nodes[i].y + sideways[i].y * sway + this.lean.y * neck * neck
      const bounce = this.legs * 3.2 * Math.sin(stride + fromHead / 34)
      const height = lift + bounce + this.out * neck * neck * 13
      ground.push({ x, y })
      raised.push({ x, y: y - height })
      thickness.push(radiusAt(fromTail, BODY_LENGTH) * (1 + breath * Math.sin(this.time * breathing + fromHead / 160)))
    }

    const end = ground[LAST]
    const heading = headingOf(ground[LAST - 4], end)
    const head: Head = {
      at: { x: end.x + Math.cos(heading) * 9 * this.out, y: end.y + Math.sin(heading) * 6 * this.out },
      yaw: this.yaw,
      lift: lift + 14 * this.out + this.legs * 3.5 * Math.sin(stride + 0.6),
      out: this.out,
      eyesOpen: this.eyes,
      ears: this.ears,
      sniff: this.sniff,
    }
    return { ground, raised, thickness, head, feet: this.feet(nodes, sideways, raised), lift }
  }

  private feet(nodes: Point[], sideways: Point[], raised: Point[]): Foot[] {
    if (this.legs < 0.02) return []
    return LEG_PAIRS.flatMap((fromHead, pair) =>
      ([1, -1] as const).map((side) => {
        const node = clamp(Math.round(LAST - fromHead / SPACING), 0, LAST)
        const phase = this.travelled / CYCLE + pair * 0.37 + (side === 1 ? 0 : 0.5)
        const cycle = phase - Math.floor(phase)
        const planted = cycle < STANCE
        const through = planted ? cycle / STANCE : (cycle - STANCE) / (1 - STANCE)
        const ahead = (planted ? 0.5 - through : through - 0.5) * CYCLE * STANCE
        const stand = clamp(node + ahead / SPACING, 0, LAST)
        const spot = this.rope
          ? nodes[Math.round(stand)]
          : this.onTrack(clamp(this.at - LAST + stand, 0, this.track.length - 1))
        const across = side * lerp(4, GIRTH + 5, this.legs)
        return {
          at: { x: spot.x + sideways[node].x * across, y: spot.y + sideways[node].y * across + 3 },
          hip: { x: raised[node].x + sideways[node].x * side * 8, y: raised[node].y + sideways[node].y * side * 8 },
          lift: planted ? 0 : Math.sin(through * Math.PI) * 10 * this.legs,
        }
      }),
    )
  }

  // Time

  update(elapsed: number) {
    this.debt = Math.min(this.debt + elapsed, 0.1)
    while (this.debt >= STEP) {
      this.debt -= STEP
      this.time += STEP
      this.decide()
      if (this.rope) this.stepRope()
      else {
        this.walk()
        if (this.pose === 'drawing') this.easeIntoLine()
      }
      this.express()
    }
  }

  private decide() {
    const { time } = this
    const idle = time - this.touchedAt
    if (this.held || this.rope) return

    if (this.pose === 'link' && !this.linkWanted && time - this.linkLeftAt > DELAY.leaveLink) {
      if (this.nameEnd !== null) {
        this.goal = this.nameEnd
        if (this.calm) this.jump()
        if (this.arrived) this.settleInName()
      } else if (time - this.linkLeftAt > 2.5) this.writeName()
    }
    if (this.brush) return this.considerNap()
    if (this.linkWanted) {
      if (this.pose !== 'link' && this.arrived && idle > DELAY.leaveSteering) this.underline()
      return
    }

    if (this.pose === 'drawing' && this.arrived && idle > DELAY.leaveDrawing) this.writeName()
    if (this.pose === 'nap' && this.arrived && idle > DELAY.leaveNap) this.writeName()
    if (this.pose === 'steered' && idle > DELAY.leaveSteering) this.writeName()
    if (this.pose === 'name' && this.arrived && !this.calm) {
      const wait = this.touchedEver ? DELAY.nextRewrite : DELAY.firstRewrite
      if (time - Math.max(this.restingSince, this.touchedAt) > wait && !this.pointerIsNear(200)) {
        this.touchedEver = true
        this.writeName()
      }
    }
    this.considerNap()
  }

  private walk() {
    if (this.steering) this.stepSteering()
    if (this.time < this.waitUntil || this.at === this.goal) return
    const pace = PACE[this.pose]
    const remaining = (this.goal - this.at) * SPACING
    if (Math.abs(remaining) < 0.5 && Math.abs(this.speed) < 200) return this.arrive()
    const top = Math.min(pace.speed, Math.sqrt(2 * pace.acceleration * Math.abs(remaining)) + 12)
    const wanted = Math.sign(remaining) * (this.steering?.fast ? top * 2 : top)
    const change = pace.acceleration * STEP
    this.speed = Math.abs(wanted) < Math.abs(this.speed) ? wanted : clamp(wanted, this.speed - change, this.speed + change)
    const step = clamp(this.speed * STEP, -Math.abs(remaining), Math.abs(remaining))
    this.at += step / SPACING
    this.travelled += step
    if (this.at === this.goal) this.arrive()
    this.trimBehind()
  }

  private arrive() {
    this.at = this.goal
    this.speed = 0
    this.restingSince = this.time
    if (this.pose === 'name') this.settleInName()
  }

  private settleInName() {
    this.track = WORD.slice()
    this.at = this.goal = this.nameEnd = LAST
    this.pose = 'name'
    this.restingSince = this.time
  }

  private stepSteering() {
    const steering = this.steering!
    if (steering.angle === null) {
      this.steering = null
      return
    }
    const turn = clamp(Math.abs(Math.sin((steering.angle - steering.heading) / 2)) * 3, 0.15, 1) * 4.6 * STEP
    const difference = Math.atan2(Math.sin(steering.angle - steering.heading), Math.cos(steering.angle - steering.heading))
    steering.heading += clamp(difference, -turn * 1.5, turn * 1.5)
    const end = this.track[this.track.length - 1]
    if (this.goal - this.at < 6) {
      this.extend([{ x: end.x + Math.cos(steering.heading) * SPACING * 1.5, y: end.y + Math.sin(steering.heading) * SPACING * 1.5 }])
      this.goal = this.track.length - 1
    }
    this.touchedAt = this.time
  }

  private express() {
    const moving = Math.abs(this.speed) > 5
    const struggling = this.held !== null && this.time - this.held.since > 1.1
    this.legs = approach(this.legs, moving || struggling || this.time < this.waitUntil ? 1 : 0, moving ? 16 : 9, STEP)
    if (this.legs < 0.005) this.legs = 0
    if (struggling) this.travelled += 900 * STEP

    const hiding = this.time < this.hideUntil
    this.out = this.calm ? 1 : approach(this.out, hiding ? 0 : 1, hiding ? 30 : 9, STEP)

    if (this.time > this.blinkAt + 0.13) this.blinkAt = this.time + 1.6 + this.random() * 4
    const blinking = !this.calm && this.time > this.blinkAt
    this.eyes = approach(this.eyes, hiding || blinking || this.asleep || this.out < 0.5 ? 0 : 1, 34, STEP)

    const target = this.lookAt()
    this.yaw = turnTowards(this.yaw, target, this.calm ? 1 : 1 - Math.exp(-(moving ? 18 : 9) * STEP))
    const reach = this.arrived && !hiding && !this.asleep && this.pose !== 'link' ? 15 : 0
    this.lean.x = approach(this.lean.x, Math.cos(this.yaw) * reach, 6, STEP)
    this.lean.y = approach(this.lean.y, Math.sin(this.yaw) * reach * 0.6, 6, STEP)

    const flap = moving ? Math.sin((this.travelled / CYCLE) * Math.PI * 4) * 0.35 + clamp(Math.abs(this.speed) / 1600, 0, 1) * 0.75 : 0
    const shaking = this.time - this.shakeAt < 0.9 ? Math.sin(this.time * 50) * 0.9 : 0
    this.earSpeed += ((flap + shaking + (this.held ? 0.3 : 0) - this.ears) * 260 - this.earSpeed * 17) * STEP
    this.ears += this.earSpeed * STEP

    const pleased =
      (this.pose === 'link' && this.arrived) ||
      (this.pose === 'drawing' && this.arrived && this.time - this.restingSince < 2.6) ||
      (this.arrived && !this.asleep && !hiding && this.pointerIsNear(150)) ||
      this.time < this.waitUntil
    this.wag = this.calm ? 0 : approach(this.wag, pleased ? 1 : 0, pleased ? 9 : 3, STEP)

    const sinceSniff = this.time - this.sniffAt
    this.sniff = sinceSniff > 0 && sinceSniff < 1.1 && !this.calm ? Math.abs(Math.sin(sinceSniff * 11)) : approach(this.sniff, 0, 12, STEP)

    for (const stroke of this.strokes) {
      if (this.pose !== 'drawing' && !stroke.live) stroke.fade -= STEP / 5
    }
    this.strokes = this.strokes.filter((stroke) => stroke.fade > 0)
  }

  private lookAt(): number {
    const nodes = this.nodes
    const nose = nodes[LAST]
    const ahead = headingOf(nodes[LAST - 6], nose)
    if (this.held && this.pointer) return headingOf(nose, this.pointer.at)
    if (!this.arrived && !this.rope && this.time > this.waitUntil) return this.speed < 0 ? Math.PI / 2 : ahead
    if (this.pose === 'link' && this.link) {
      const looksUp = this.calm || Math.sin(this.time * 1.3) > -0.4
      return looksUp ? headingOf(nose, { x: (this.link.left + this.link.right) / 2, y: this.link.bottom - 20 }) : Math.PI / 2
    }
    if (this.pose === 'drawing' && !this.brush && this.time - this.restingSince < 1.6) return Math.PI / 2
    if (this.pointer && this.time - this.pointer.movedAt < 5 && distance(nose, this.pointer.at) > 12) {
      return headingOf(nose, this.pointer.at)
    }
    return !this.calm && Math.sin(this.time * 0.31 + 3) > 0.55 ? ahead : Math.PI / 2 - 0.25
  }

  // Places to go

  private writeName() {
    this.go(WORD, headingOf(WORD[0], WORD[3]), 'name')
    this.nameEnd = this.track.length - 1
  }

  private comeTo(target: Point) {
    this.layDownRope()
    const nose = this.track[Math.min(this.track.length - 1, Math.ceil(this.at))]
    const gap = distance(nose, target)
    if (gap < 34) {
      this.sniffAt = this.time
      return
    }
    const angle = headingOf(nose, target)
    const stop = { x: target.x - Math.cos(angle) * 30, y: target.y - Math.sin(angle) * 30 }
    this.go([stop], angle, 'drawing')
    this.sniffAt = this.time + (this.track.length - 1 - this.at) * SPACING / 1500 + 0.35
  }

  private draw(at: Point) {
    const stroke = this.liveStroke()
    if (!stroke || !this.brush) return
    const gap = distance(this.brush, at)
    if (gap <= BRUSH_STRING) return
    const next = {
      x: lerp(at.x, this.brush.x, BRUSH_STRING / gap),
      y: lerp(at.y, this.brush.y, BRUSH_STRING / gap),
    }
    const wasTap = stroke.length < TAP_LENGTH
    stroke.length += distance(this.brush, next)
    stroke.points.push(next)
    this.brush = next
    this.touch()
    if (stroke.length < TAP_LENGTH) return
    if (wasTap) this.follow(stroke)
    else this.extend([next])
    this.goal = this.track.length - 1
    if (this.calm) this.goal = this.at
  }

  private follow(stroke: Stroke) {
    const [first] = stroke.points
    const angle = headingOf(first, stroke.points[stroke.points.length - 1])
    const continues = this.pose === 'drawing' && !this.rope && this.time - this.lastStrokeEnd < DELAY.joinStrokes
    if (continues) {
      this.extend(this.wayTo(first, angle))
      this.extend(stroke.points)
      return
    }
    this.strokes = this.strokes.filter((s) => s === stroke)
    const wasResting = this.arrived
    this.go(stroke.points, angle, 'drawing')
    if (wasResting && !this.calm) this.waitUntil = this.time + 0.2
  }

  private underline() {
    if (!this.link || this.held || this.brush) return
    const { left, right, bottom } = this.link
    const y = bottom + GIRTH + 7
    const besideText = Math.max(right, this.text?.right ?? right) + 22
    const path = [
      { x: besideText, y },
      { x: left + 8, y },
      { x: left - 14, y: y + 6 },
      { x: left - 34, y: y + 20 },
    ]
    if (this.pose === 'link' && this.nameEnd !== null) {
      this.goal = this.track.length - 1
      if (this.calm && !this.arrived) this.jump()
      return
    }
    if (this.pose === 'name' && this.arrived) {
      this.extend(this.wayTo(path[0], Math.PI))
      this.extend(path)
      this.pose = 'link'
      this.goal = this.track.length - 1
      if (this.calm) this.jump()
      return
    }
    this.go(path, Math.PI, 'link')
  }

  private considerNap() {
    if (this.calm || this.napRefused || !this.pointer || this.rope || this.pose === 'link' || this.linkWanted) return
    const stroke = this.liveStroke()
    const underFinger = stroke && stroke.length < TAP_LENGTH && this.pressedAt !== null
    const still = this.time - Math.max(this.pointer.movedAt, this.pressedAt ?? 0)
    if (underFinger ? still < DELAY.napUnderFinger : !this.pointer.hovering || this.brush || still < DELAY.nap) return
    const watchingDrawing = this.pose === 'drawing' && this.strokes.some((s) => !s.live)
    if (!this.arrived || this.asleep || watchingDrawing) return
    this.napRefused = true
    const path = this.coilAround(this.pointer.at)
    if (!path) return
    if (stroke) this.strokes.pop()
    this.brush = null
    this.touch()
    this.go(path, headingOf(path[0], path[2]), 'nap')
  }

  /** A spiral that ends beside the given point, as wide as the whole body needs. */
  private coilAround(centre: Point): Point[] | null {
    const gap = GIRTH * 2 + 3
    const inner = 34
    const outer = Math.sqrt((BODY_LENGTH * gap) / Math.PI + inner * inner)
    const room = outer + GIRTH + 6
    const { bounds, text } = this
    if (bounds.right - bounds.left < room * 2 || bounds.bottom - bounds.top < room * 2 + 20) return null
    const inside = (p: Point): Point => ({
      x: clamp(p.x, bounds.left + room, bounds.right - room),
      y: clamp(p.y, bounds.top + room + 20, bounds.bottom - room),
    })
    let middle = inside(centre)
    if (text) {
      const gapToText = (p: Point) => distance(p, { x: clamp(p.x, text.left, text.right), y: clamp(p.y, text.top, text.bottom) })
      const options = Array.from({ length: 24 }, (_, i) => (i / 24) * Math.PI * 2).map((direction) =>
        inside({ x: centre.x + Math.cos(direction) * outer * 0.7, y: centre.y + Math.sin(direction) * outer * 0.7 }),
      )
      for (const option of options) {
        if (gapToText(middle) >= room) break
        if (gapToText(option) > gapToText(middle)) middle = option
      }
      if (gapToText(middle) < room - 120) return null
    }
    if (distance(middle, centre) > outer * 0.85) return null
    const from = this.track[this.track.length - 1]
    let angle = headingOf(middle, from) + 0.9
    let radius = outer
    const path: Point[] = []
    while (radius > inner) {
      path.push({ x: middle.x + Math.cos(angle) * radius, y: middle.y + Math.sin(angle) * radius })
      const turn = SPACING / radius
      angle += turn
      radius -= (gap * turn) / (Math.PI * 2)
    }
    return path
  }

  private go(path: Point[], startAngle: number, pose: Pose) {
    this.layDownRope()
    this.cutAhead()
    this.steering = null
    this.extend(this.wayTo(path[0], startAngle))
    if (pose === 'name') this.joinWord()
    else this.extend(path)
    this.goal = this.track.length - 1
    this.nameEnd = null
    this.pose = pose
    if (this.calm && !this.liveStroke()) this.jump()
  }

  private wayTo(target: Point, angle: number): Point[] {
    const end = this.track.length - 1
    const { left, right, top, bottom } = this.bounds
    const allowed = ({ x, y }: Point) => x > left + 20 && x < right - 20 && y > top + 40 && y < bottom - 20
    return connect(this.track[end], this.headingAt(end), target, angle, TURN_RADIUS, allowed)
  }

  /** The word keeps its exact points, so that the dog always lies down in the same place. */
  private joinWord() {
    while (this.track.length > 1 && distance(this.track[this.track.length - 1], WORD[0]) < SPACING * 0.5) this.track.pop()
    this.track.push(...WORD)
  }

  private jump() {
    this.jumps++
    this.arrive()
    if (this.pose === 'drawing') for (let pass = 0; pass < 60; pass++) this.easeIntoLine()
    this.yaw = this.lookAt()
  }

  // The track

  private onTrack(index: number): Point {
    const i = clamp(Math.floor(index), 0, this.track.length - 1)
    const a = this.track[i]
    const b = this.track[Math.min(i + 1, this.track.length - 1)]
    return { x: lerp(a.x, b.x, index - i), y: lerp(a.y, b.y, index - i) }
  }

  private headingAt(index: number): number {
    return headingOf(this.track[Math.max(0, index - 3)], this.track[index])
  }

  private extend(path: Point[]) {
    const { bounds } = this
    const margin = GIRTH + 8
    let end = this.track[this.track.length - 1]
    for (const raw of path) {
      const p = {
        x: clamp(raw.x, bounds.left + margin, bounds.right - margin),
        y: clamp(raw.y, bounds.top + margin + 45, bounds.bottom - margin),
      }
      let gap = distance(end, p)
      while (gap >= SPACING) {
        end = { x: lerp(end.x, p.x, SPACING / gap), y: lerp(end.y, p.y, SPACING / gap) }
        this.track.push(end)
        gap = distance(end, p)
      }
    }
  }

  /** The body cannot fold, so a sharp corner in a drawn line slowly opens into a bend. */
  private easeIntoLine() {
    openBends(this.track, SPACING, BEND_RADIUS)
    spaceOut(this.track, SPACING * 0.9, SPACING * 1.03, false)
    spaceOut(this.track, SPACING * 0.9, SPACING * 1.03, true)
  }

  private cutAhead() {
    this.track.length = Math.min(this.track.length, Math.ceil(this.at) + 1)
    this.goal = this.track.length - 1
  }

  private trimBehind() {
    const spare = Math.floor(this.at) - LAST - 200
    if (spare < 200 || this.pose === 'link') return
    this.track.splice(0, spare)
    this.at -= spare
    this.goal -= spare
    if (this.nameEnd !== null) this.nameEnd -= spare
  }

  // The rope

  private grab(node: number) {
    const points = this.nodes.map((p) => ({ ...p }))
    const home = this.pose === 'name' && this.arrived ? WORD : points
    this.rope = { points, velocity: points.map(() => ({ x: 0, y: 0 })), home: home.map((p) => ({ ...p })), loose: !this.arrived, still: 0 }
    this.held = { node, since: this.time }
    this.speed = 0
    this.steering = null
    this.hideUntil = Math.min(this.hideUntil, this.time)
  }

  private stepRope() {
    const rope = this.rope!
    const { points, velocity } = rope
    const before = points.map((p) => ({ ...p }))
    const hand = this.held && this.pointer ? this.pointer.at : null

    if (this.held && hand) {
      const grip = points[this.held.node]
      const pull = 1 - Math.exp(-38 * STEP)
      grip.x = lerp(grip.x, hand.x, pull)
      grip.y = lerp(grip.y, hand.y, pull)
      if (this.time - this.held.since > 1.1 && this.held.node < LAST - 20) {
        const nose = points[LAST]
        const away = headingOf(hand, nose)
        nose.x += Math.cos(away) * 260 * STEP
        nose.y += Math.sin(away) * 260 * STEP
      }
      if (rope.loose) openBends(points, SPACING, BEND_RADIUS)
      this.pullAlong(this.held.node, 1)
      this.pullAlong(this.held.node, -1)
    } else if (!rope.loose) {
      let farthest = 0
      points.forEach((p, i) => {
        const v = velocity[i]
        const home = rope.home[i]
        v.x += ((home.x - p.x) * 420 - v.x * 22) * STEP
        v.y += ((home.y - p.y) * 420 - v.y * 22) * STEP
        p.x += v.x * STEP
        p.y += v.y * STEP
        farthest = Math.max(farthest, distance(p, home) + Math.hypot(v.x, v.y) * 0.02)
      })
      if (farthest < 0.4) this.rope = null
      return
    } else {
      const shared = smooth(velocity, 12)
      points.forEach((p, i) => {
        const v = (velocity[i] = { ...shared[i] })
        const speed = Math.hypot(v.x, v.y)
        const slowed = speed > 0 ? clamp(speed - FRICTION * STEP, 0, FASTEST_SLIDE) / speed : 0
        v.x *= slowed
        v.y *= slowed
        p.x += v.x * STEP
        p.y += v.y * STEP
      })
      for (let pass = 0; pass < 10; pass++) {
        if (pass % 5 === 0) openBends(points, SPACING, BEND_RADIUS)
        spaceOut(points, SPACING * 0.85, SPACING * 1.03, pass % 2 === 0)
      }
    }

    const { bounds } = this
    // Taking on little of the speed keeps a stretched body from snapping back like elastic.
    const response = this.held ? 0.5 : 0.15
    points.forEach((p, i) => {
      p.x = clamp(p.x, bounds.left + GIRTH, bounds.right - GIRTH)
      p.y = clamp(p.y, bounds.top + GIRTH, bounds.bottom - GIRTH)
      const v = { x: (p.x - before[i].x) / STEP, y: (p.y - before[i].y) / STEP }
      velocity[i] = { x: lerp(velocity[i].x, v.x, response), y: lerp(velocity[i].y, v.y, response) }
      if (distance(p, rope.home[i]) > LOOSE_AFTER) rope.loose = true
    })
    for (let i = 1; i < LAST; i++) {
      const moving = Math.hypot(velocity[i].x, velocity[i].y)
      if (moving < 20) continue
      points[i].x = lerp(points[i].x, (points[i - 1].x + points[i + 1].x) / 2, 0.12)
      points[i].y = lerp(points[i].y, (points[i - 1].y + points[i + 1].y) / 2, 0.12)
    }

    if (this.held) return
    const fastest = Math.max(...points.map((p, i) => distance(p, before[i]))) / STEP
    rope.still = fastest < 40 ? rope.still + STEP : 0
    if (rope.still > 0.25 && this.shakeAt < this.touchedAt) this.shakeAt = this.time
    if (rope.still > 1.15) this.writeName()
  }

  /** Walks along the rope from one node and moves each neighbour only if it is tugged or crowded. */
  private pullAlong(from: number, direction: 1 | -1) {
    const { points } = this.rope!
    const longest = SPACING * 1.05
    const shortest = SPACING * 0.8
    for (let i = from + direction; i >= 0 && i <= LAST; i += direction) {
      const anchor = points[i - direction]
      const p = points[i]
      const gap = distance(anchor, p)
      const wanted = clamp(gap, shortest, longest)
      if (gap === wanted) continue
      if (gap === 0) {
        p.x += SPACING
        continue
      }
      p.x = lerp(anchor.x, p.x, wanted / gap)
      p.y = lerp(anchor.y, p.y, wanted / gap)
    }
  }

  /** Turns the rope back into a track with evenly spaced points. */
  private layDownRope() {
    if (!this.rope) return
    const { points } = this.rope
    this.rope = null
    this.held = null
    const fromHead = [points[LAST]]
    for (let i = LAST - 1; i >= 0; i--) {
      let end = fromHead[fromHead.length - 1]
      let gap = distance(end, points[i])
      while (gap >= SPACING) {
        end = { x: lerp(end.x, points[i].x, SPACING / gap), y: lerp(end.y, points[i].y, SPACING / gap) }
        fromHead.push(end)
        gap = distance(end, points[i])
      }
    }
    while (fromHead.length < NODES) {
      const a = fromHead[fromHead.length - 2] ?? { x: points[LAST].x + SPACING, y: points[LAST].y }
      const b = fromHead[fromHead.length - 1]
      fromHead.push({ x: 2 * b.x - a.x, y: 2 * b.y - a.y })
    }
    this.track = fromHead.slice(0, NODES).reverse()
    this.at = this.goal = LAST
    this.nameEnd = null
    this.pose = 'drawing'
  }

  // Small helpers

  private frighten() {
    if (!this.pointer || this.calm || this.pose !== 'name' || !this.arrived || this.out < 0.9) return
    const nose = this.nodes[LAST]
    if (this.pointer.speed < 3200 * this.nerve || distance(nose, this.pointer.at) > 190) return
    this.nerve *= 1.7
    this.frightened = true
    this.hideUntil = this.time + 1.1 + this.random() * 0.5
  }

  private liveStroke(): Stroke | null {
    const last = this.strokes[this.strokes.length - 1]
    return last?.live ? last : null
  }

  private pointerIsNear(reach: number): boolean {
    if (!this.pointer || this.time - this.pointer.movedAt > 8) return false
    const { at } = this.pointer
    return this.nodes.some((node, i) => i % 6 === 0 && distance(node, at) < reach)
  }

  private touch() {
    this.touchedAt = this.time
    this.touchedEver = true
  }

  private random(): number {
    this.seed = (this.seed * 16807) % 2147483647
    return this.seed / 2147483647
  }
}
