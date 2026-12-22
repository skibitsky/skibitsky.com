import { bodyChunks, BODY_LENGTH, radiusAt, SPACING, WORD, WORD_BOX, type Shape } from './body.ts'

/** Offsets with one decimal keep the markup small. Rounding each position keeps the errors from adding up. */
function outline(points: Shape['points']): string {
  const rounded = points.map((p) => [Math.round(p.x * 10), Math.round(p.y * 10)])
  const steps = rounded.slice(1).map(([x, y], i) => `${(x - rounded[i][0]) / 10} ${(y - rounded[i][1]) / 10}`)
  return `M${rounded[0][0] / 10} ${rounded[0][1] / 10}l${steps.join(' ')}z`.replaceAll(' -', '-')
}

/** The dog lying still as the word, for the first paint and for visitors without JavaScript. */
export function Picture() {
  const thickness = WORD.map((_, i) => radiusAt(i * SPACING, BODY_LENGTH))
  const chunks = bodyChunks(WORD, thickness)
  const { left, top, right, bottom } = WORD_BOX
  return (
    <svg
      className="picture"
      viewBox={`${left} ${top} ${right - left} ${bottom - top}`}
      role="img"
      aria-label="A very long dog, lying down in the shape of the word gleb."
    >
      <path className="shadow" transform="translate(6 8)" d={chunks.flatMap((c) => c.outline.map((s) => outline(s.points))).join('')} />
      {chunks.map((chunk, i) => (
        <g key={i}>
          <path className="outline" d={chunk.outline.map((s) => outline(s.points)).join('')} />
          {i > 0 && <use href={`#part${i - 1}`} />}
          <g id={`part${i}`}>
            {chunk.inside.map((shape, j) => (
              <path key={j} className={shape.tone} d={outline(shape.points)} />
            ))}
          </g>
        </g>
      ))}
    </svg>
  )
}
