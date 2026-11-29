import { useState } from 'react'
import StepThrough from '../components/StepThrough.tsx'
import type { LessonStep } from '../db.ts'

// The home page for visitors without an account: what the app does, a live
// example flashcard with direct feedback and a visual lesson, why studying
// this way works, and the way in ("Create account").

// ---------- The example on this page (clearly marked as an example) ----------

const EXAMPLE = {
  topic: 'Recursion',
  question: 'What does factorial(3) return when factorial(n) = n × factorial(n − 1) and factorial(0) = 1?',
  choices: ['3', '6', '9', 'It never stops'],
  answer: '6',
}

const EXAMPLE_LESSON: LessonStep[] = [
  {
    visual: {
      kind: 'diagram',
      caption: 'Each call waits for the one below it',
      boxes: [
        { id: 'a', label: 'factorial(3)', highlight: true },
        { id: 'b', label: 'factorial(2)', highlight: false },
        { id: 'c', label: 'factorial(1)', highlight: false },
        { id: 'd', label: 'factorial(0) = 1', highlight: false },
      ],
      arrows: [
        { from: 'a', to: 'b', label: 'calls' },
        { from: 'b', to: 'c', label: 'calls' },
        { from: 'c', to: 'd', label: 'calls' },
      ],
    },
    explanation: 'factorial(3) can’t answer yet, so it calls factorial(2), which calls factorial(1), down to factorial(0).',
  },
  {
    visual: {
      kind: 'diagram',
      caption: 'The base case answers right away',
      boxes: [
        { id: 'a', label: 'factorial(3)', highlight: false },
        { id: 'b', label: 'factorial(2)', highlight: false },
        { id: 'c', label: 'factorial(1)', highlight: false },
        { id: 'd', label: 'factorial(0) = 1', highlight: true },
      ],
      arrows: [
        { from: 'a', to: 'b', label: 'calls' },
        { from: 'b', to: 'c', label: 'calls' },
        { from: 'c', to: 'd', label: 'calls' },
      ],
    },
    explanation: 'factorial(0) is the base case: it returns 1 without calling itself. Now the answers flow back up.',
  },
  {
    visual: {
      kind: 'table',
      caption: 'Multiplying on the way back up',
      columns: ['Call', 'Works out', 'Returns'],
      rows: [
        ['factorial(1)', '1 × 1', '1'],
        ['factorial(2)', '2 × 1', '2'],
        ['factorial(3)', '3 × 2', '6'],
      ],
      highlightCells: [{ row: 2, column: 2 }],
    },
    explanation: 'Each call multiplies its n by the answer from below: 1, then 2, then 6. So factorial(3) returns 6.',
  },
]

// ---------- Small drawings ----------

// A hand-drawn style arrow between the steps of "How it works".
function SketchArrow({ flip = false }: { flip?: boolean }) {
  return (
    <svg className={`sketch-arrow ${flip ? 'flip' : ''}`} viewBox="0 0 120 120" aria-hidden="true">
      <path className="sketch-track" d="M60 6 C 20 30, 100 60, 60 104" />
      <path className="sketch-line" d="M60 6 C 20 30, 100 60, 60 104" />
      <path className="sketch-head" d="M44 92 L60 108 L74 90" />
    </svg>
  )
}

function FileChip({ kind, name }: { kind: string; name: string }) {
  return (
    <span className="lp-file">
      <span className={`lp-file-kind ${kind.toLowerCase()}`}>{kind}</span>
      {name}
    </span>
  )
}

// ---------- The live example ----------

function ExampleFlashcard() {
  const [picked, setPicked] = useState<string | null>(null)
  const [lessonOpen, setLessonOpen] = useState(false)
  const answered = picked !== null
  const right = picked === EXAMPLE.answer

  return (
    <div className="lp-demo">
      <div className="mc-card">
        <p className="mc-topic">
          <span>Topic:</span> {EXAMPLE.topic}
        </p>
        <p className="mc-question">
          <span>Question:</span> {EXAMPLE.question}
        </p>
        <div className="mc-choices" role="group" aria-label="Answers">
          {EXAMPLE.choices.map((choice, i) => {
            const state = !answered ? '' : choice === EXAMPLE.answer ? 'right' : choice === picked ? 'wrong' : 'dim'
            return (
              <button key={choice} className={`mc-choice ${state}`} disabled={answered} onClick={() => setPicked(choice)}>
                <span className="mc-letter">{String.fromCharCode(65 + i)}</span>
                <span>{choice}</span>
              </button>
            )
          })}
        </div>
        {answered && (
          <p className={`mc-result ${right ? 'right' : 'wrong'}`} role="status">
            {right ? 'Correct! Instant feedback, every question.' : `Not quite. The answer is ${EXAMPLE.answer}.`}
          </p>
        )}
      </div>

      <div className="lp-demo-buttons">
        <button className="secondary" onClick={() => setLessonOpen(!lessonOpen)}>
          {lessonOpen ? 'Hide the lesson' : 'See lesson for this question'}
        </button>
        {answered && (
          <button
            className="secondary"
            onClick={() => {
              setPicked(null)
              setLessonOpen(false)
            }}
          >
            Try the question again
          </button>
        )}
      </div>

      {lessonOpen && (
        <div className="lp-lesson">
          <p className="lesson-paragraph">
            A recursive function solves a problem by calling itself on a smaller version of it, until it reaches a base
            case it can answer directly.
          </p>
          <StepThrough steps={EXAMPLE_LESSON} />
        </div>
      )}
      <p className="lp-example-note">This is an example. In the app, every question and lesson comes from your own course content.</p>
    </div>
  )
}

// ---------- The page ----------

interface Props {
  onCreateAccount: () => void
  onSignIn: () => void
}

export default function LandingScreen({ onCreateAccount, onSignIn }: Props) {
  const scrollToHow = () => document.getElementById('how')?.scrollIntoView({ behavior: 'smooth' })

  return (
    <div className="landing">
      {/* ---- Intro ---- */}
      <header className="lp-hero">
        <div className="lp-hero-inner">
          <div className="lp-top">
            <div className="lp-brand">
              <img src="/icon.svg" alt="" width={36} height={36} />
              <span>Study App</span>
            </div>
            <button className="lp-signin-link" onClick={onSignIn}>
              Sign in
            </button>
          </div>
          <h1>
            Your course content, turned into <em>flashcards</em> and <em>visual lessons</em>.
          </h1>
          <p className="lp-lead">
            Upload your slides, PDFs, syllabus and practice tests. Study App reads them and builds multiple-choice
            flashcards and step-by-step lessons from exactly what your course covers.
          </p>
          <div className="lp-cta">
            <button className="lp-button primary-light" onClick={onCreateAccount}>
              Create account
            </button>
            <button className="lp-button ghost" onClick={onSignIn}>
              Sign in
            </button>
          </div>
          <p className="lp-small">
            An access code is needed to create an account.{' '}
            <button className="lp-inline-link" onClick={scrollToHow}>
              See how it works ↓
            </button>
          </p>
        </div>
      </header>

      {/* ---- How it works ---- */}
      <section className="lp-section" id="how">
        <h2>How it works</h2>

        <div className="lp-flow">
          <div className="lp-stage">
            <span className="lp-step-number">1</span>
            <h3>Upload your course content</h3>
            <p>Keep each course tidy: one folder per week or topic.</p>
            <div className="lp-folders">
              <div className="lp-folder">
                <p className="lp-folder-name">
                  <span className="badge week">3</span> CS 101 · Week 3
                </p>
                <div className="lp-files">
                  <FileChip kind="PDF" name="Lecture 6" />
                  <FileChip kind="PPTX" name="Recursion slides" />
                  <FileChip kind="PDF" name="Practice test" />
                </div>
              </div>
              <div className="lp-folder">
                <p className="lp-folder-name">
                  <span className="badge topic">C</span> Biology · Cell division
                </p>
                <div className="lp-files">
                  <FileChip kind="PDF" name="Syllabus" />
                  <FileChip kind="WORD" name="Lab notes" />
                  <FileChip kind="TEXT" name="My notes" />
                </div>
              </div>
            </div>
          </div>

          <SketchArrow />

          <div className="lp-stage lp-engine">
            <span className="lp-step-number">2</span>
            <h3>Study App reads it for you</h3>
            <p>
              It finds every topic, keeps the facts your course actually teaches, and skips the clutter: slide
              headers, logos and dates.
            </p>
            <div className="lp-pills">
              <span>Topics found</span>
              <span>Key facts kept</span>
              <span>Clutter removed</span>
            </div>
          </div>

          <SketchArrow flip />

          <div className="lp-stage">
            <span className="lp-step-number">3</span>
            <h3>Study with flashcards and visual lessons</h3>
            <div className="lp-outputs">
              <div className="lp-output">
                <span className="lp-output-icon" aria-hidden="true">
                  ✓
                </span>
                <div>
                  <h4>Multiple-choice flashcards</h4>
                  <p>Questions on every topic, with instant feedback on each answer.</p>
                </div>
              </div>
              <div className="lp-output">
                <span className="lp-output-icon lesson" aria-hidden="true">
                  ▶
                </span>
                <div>
                  <h4>Visual lessons</h4>
                  <p>Don’t know an answer? Open its lesson and step through the idea, one picture at a time.</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ---- Live example ---- */}
      <section className="lp-section lp-try">
        <h2>Try a flashcard</h2>
        <p className="lp-section-lead">Pick an answer. Then open the lesson to see the idea step by step.</p>
        <ExampleFlashcard />
      </section>

      {/* ---- Why it works ---- */}
      <section className="lp-section">
        <h2>Why studying this way works</h2>
        <div className="lp-reasons">
          <div className="lp-reason">
            <h3>Recall beats rereading</h3>
            <p>
              Research on the “testing effect”, also called retrieval practice, has found that pulling an answer from
              memory strengthens it more than reading the same material again. It helps you remember longer and do
              better on tests.
            </p>
          </div>
          <div className="lp-reason">
            <h3>Feedback right away</h3>
            <p>
              Seeing whether you were right as soon as you answer, and what the right answer is, helps fix mistakes
              before they stick.
            </p>
          </div>
          <div className="lp-reason">
            <h3>See it, then practice it</h3>
            <p>
              Step-by-step visual lessons show how an idea works, and practice questions make you walk through it
              yourself, so you learn the topic, not only the answer.
            </p>
          </div>
        </div>
      </section>

      {/* ---- Way in ---- */}
      <section className="lp-final">
        <h2>Ready to study smarter?</h2>
        <p>Have an access code? Create your account and upload your first course.</p>
        <div className="lp-cta center">
          <button className="lp-button primary-light" onClick={onCreateAccount}>
            Create account
          </button>
          <button className="lp-button ghost" onClick={onSignIn}>
            Sign in
          </button>
        </div>
      </section>
    </div>
  )
}
