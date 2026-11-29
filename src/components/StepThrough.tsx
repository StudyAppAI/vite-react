import { useState } from 'react'
import type { LessonStep } from '../db.ts'
import VisualView from './VisualView.tsx'

// A step-by-step visual the user taps through.
export default function StepThrough({ steps }: { steps: LessonStep[] }) {
  const [index, setIndex] = useState(0)
  const step = steps[Math.min(index, steps.length - 1)]
  if (!step) return null

  return (
    <div className="step-through">
      <div className="step-count">
        Step {index + 1} of {steps.length}
        <span className="step-dots" aria-hidden="true">
          {steps.map((_, i) => (
            <span key={i} className={i === index ? 'on' : ''} />
          ))}
        </span>
      </div>
      {step.visual && <VisualView visual={step.visual} />}
      <p className="step-explanation">{step.explanation}</p>
      <div className="step-buttons">
        <button className="secondary" disabled={index === 0} onClick={() => setIndex(index - 1)}>
          ‹ Previous step
        </button>
        <button className="primary" disabled={index === steps.length - 1} onClick={() => setIndex(index + 1)}>
          Next step ›
        </button>
      </div>
    </div>
  )
}
