import type { Visual } from '../db.ts'

// Draws one lesson visual: a diagram of boxes and arrows, a table, or lines
// of math, code or text.
export default function VisualView({ visual }: { visual: Visual }) {
  return (
    <figure className="visual">
      {visual.kind === 'diagram' && <Diagram visual={visual} />}
      {visual.kind === 'table' && <TableVisual visual={visual} />}
      {visual.kind === 'lines' && <LinesVisual visual={visual} />}
      {visual.caption && <figcaption>{visual.caption}</figcaption>}
    </figure>
  )
}

// Boxes top to bottom. An arrow between two neighbouring boxes is drawn
// between them; any other arrows are listed underneath.
function Diagram({ visual }: { visual: Extract<Visual, { kind: 'diagram' }> }) {
  const index = new Map(visual.boxes.map((b, i) => [b.id, i]))
  const between = (i: number) =>
    visual.arrows.find(
      (a) =>
        (index.get(a.from) === i && index.get(a.to) === i + 1) ||
        (index.get(a.from) === i + 1 && index.get(a.to) === i),
    )
  const others = visual.arrows.filter((a) => Math.abs((index.get(a.from) ?? 0) - (index.get(a.to) ?? 0)) !== 1)
  const label = (id: string) => visual.boxes[index.get(id) ?? 0]?.label ?? id

  return (
    <div className="diagram">
      {visual.boxes.map((b, i) => {
        const arrow = between(i)
        return (
          <div key={b.id} className="diagram-item">
            <div className={`diagram-box ${b.highlight ? 'on' : ''}`}>{b.label}</div>
            {arrow && (
              <div className="diagram-arrow">
                <span aria-hidden="true">{index.get(arrow.from) === i ? '↓' : '↑'}</span>
                {arrow.label && <span className="arrow-label">{arrow.label}</span>}
              </div>
            )}
          </div>
        )
      })}
      {others.length > 0 && (
        <ul className="diagram-others">
          {others.map((a, i) => (
            <li key={i}>
              {label(a.from)} → {label(a.to)}
              {a.label && `: ${a.label}`}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function TableVisual({ visual }: { visual: Extract<Visual, { kind: 'table' }> }) {
  const on = new Set(visual.highlightCells.map((c) => `${c.row}:${c.column}`))
  return (
    <div className="visual-table-wrap">
      <table className="visual-table">
        <thead>
          <tr>
            {visual.columns.map((c, i) => (
              <th key={i}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {visual.rows.map((row, r) => (
            <tr key={r}>
              {row.map((cell, c) => (
                <td key={c} className={on.has(`${r}:${c}`) ? 'on' : ''}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function LinesVisual({ visual }: { visual: Extract<Visual, { kind: 'lines' }> }) {
  return (
    <pre className="visual-lines">
      {visual.lines.map((line, i) => (
        <span key={i} className={i === visual.highlightLine ? 'on' : ''}>
          {line || ' '}
          {'\n'}
        </span>
      ))}
    </pre>
  )
}
