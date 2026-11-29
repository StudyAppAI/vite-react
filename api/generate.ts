// POST /api/generate
// Headers: Authorization: Bearer <Supabase access token>
// Body:    { action, ...content for that action }
//
// Checks the account and its credits, picks the prompt for the action from
// prompts.ts, asks Claude for JSON in a fixed shape, deducts the exact cost
// in credits, checks that JSON, and returns it with the new balance.

import Anthropic from '@anthropic-ai/sdk'
import { ConfigError, authenticate, creditsFor, json, spendCredits } from './_lib/auth.js'
import {
  prompts,
  type ActionName,
  type BuildTopicTableInput,
  type FlashcardInput,
  type LessonExtraInput,
  type LessonInput,
  type TopicRow,
} from './prompts.js'

// Claude Haiku 5.5. It has no server-side fallback model, so a declined
// request is reported to the user as declined.
const MODEL = 'claude-haiku-5-5'

// How much Claude thinks before answering (thinking is billed like output).
// These jobs follow detailed prompts, so little thinking is needed: "low" is
// cheaper and faster than Haiku 5.5's default of "medium".
const EFFORT = 'low'

// The workspace ID from Vercel, without stray spaces or quotes.
function workspaceId(): string | undefined {
  const value = process.env.ANTHROPIC_WORKSPACE_ID?.trim().replace(/^["']+|["']+$/g, '').trim()
  return value || undefined
}

// The message inside an error from the Claude API.
function apiMessage(e: InstanceType<typeof Anthropic.APIError>): string {
  const inner = (e.error as { error?: { message?: unknown } } | undefined)?.error?.message
  return typeof inner === 'string' ? inner : e.message
}

class BadOutput extends Error {}
class BadInput extends Error {}

// ---------- Small helpers ----------

const isText = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0
const text = (v: unknown, fallback = '') => (isText(v) ? v.trim() : fallback)
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v)
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const key = (s: string) => s.trim().toLowerCase()

function readTopic(v: unknown): TopicRow | null {
  const t = v as Record<string, unknown>
  if (!isText(t?.topic)) return null
  return { topic: t.topic.trim(), courseContent: text(t.courseContent), explanation: text(t.explanation) }
}

// ---------- JSON shapes Claude must return ----------

const str = { type: 'string' }
const strList = { type: 'array', items: str }
const obj = (properties: Record<string, unknown>) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
})

const visualSchema = obj({
  kind: { type: 'string', enum: ['diagram', 'table', 'lines'] },
  caption: str,
  boxes: { type: 'array', items: obj({ id: str, label: str, highlight: { type: 'boolean' } }) },
  arrows: { type: 'array', items: obj({ from: str, to: str, label: str }) },
  columns: strList,
  rows: { type: 'array', items: strList },
  highlightCells: { type: 'array', items: obj({ row: { type: 'integer' }, column: { type: 'integer' } }) },
  lines: strList,
  highlightLine: { type: 'integer' },
})
const stepsSchema = { type: 'array', items: obj({ visual: visualSchema, explanation: str }) }
const questionRowsSchema = obj({
  rows: { type: 'array', items: obj({ topic: str, question: str, correctAnswer: str, wrongAnswers: strList }) },
})

// ---------- Checking visuals ----------

// Returns a visual the app can draw, or null if it can't be used.
function cleanVisual(v: unknown) {
  const raw = v as Record<string, unknown>
  const caption = text(raw?.caption)
  if (raw?.kind === 'diagram') {
    const boxes = list(raw.boxes)
      .map((b) => b as Record<string, unknown>)
      .filter((b) => isText(b?.id) && isText(b?.label))
      .slice(0, 12)
      .map((b) => ({ id: String(b.id), label: String(b.label).trim(), highlight: b.highlight === true }))
    const ids = new Set(boxes.map((b) => b.id))
    const arrows = list(raw.arrows)
      .map((a) => a as Record<string, unknown>)
      .filter((a) => ids.has(String(a?.from)) && ids.has(String(a?.to)))
      .map((a) => ({ from: String(a.from), to: String(a.to), label: text(a.label) }))
    return boxes.length ? { kind: 'diagram' as const, caption, boxes, arrows } : null
  }
  if (raw?.kind === 'table') {
    const columns = list(raw.columns).map((c) => text(c)).slice(0, 8)
    if (columns.length === 0) return null
    const rows = list(raw.rows)
      .slice(0, 15)
      .map((r) => columns.map((_, i) => text(list(r)[i])))
    const highlightCells = list(raw.highlightCells)
      .map((c) => c as Record<string, unknown>)
      .filter(
        (c) =>
          isInt(c?.row) && isInt(c?.column) && c.row >= 0 && c.row < rows.length && c.column >= 0 && c.column < columns.length,
      )
      .map((c) => ({ row: c.row as number, column: c.column as number }))
    return { kind: 'table' as const, caption, columns, rows, highlightCells }
  }
  if (raw?.kind === 'lines') {
    const lines = list(raw.lines)
      .map((l) => (typeof l === 'string' ? l : ''))
      .slice(0, 20)
    if (!lines.some(isText)) return null
    const highlightLine = isInt(raw.highlightLine) && raw.highlightLine < lines.length ? raw.highlightLine : -1
    return { kind: 'lines' as const, caption, lines, highlightLine }
  }
  return null
}

function cleanSteps(v: unknown) {
  const steps = list(v)
    .map((s) => s as Record<string, unknown>)
    .filter((s) => isText(s?.explanation))
    .map((s) => ({ visual: cleanVisual(s.visual), explanation: String(s.explanation).trim() }))
  if (steps.length === 0) throw new BadOutput('no usable steps')
  return steps
}

// ---------- Checking question rows ----------

// Keeps rows for known topics with a question, a right answer and three
// different wrong answers; at most `perTopic` per topic; no repeats.
function cleanRows(data: unknown, input: FlashcardInput, perTopic: number) {
  const topics = new Map(input.topics.map((t) => [key(t.topic), t]))
  const seen = new Set(input.topics.flatMap((t) => t.existingQuestions.map(key)))
  const counts = new Map<string, number>()
  const rows = []
  for (const r of list((data as { rows?: unknown })?.rows)) {
    const row = r as Record<string, unknown>
    if (!isText(row?.topic) || !isText(row?.question) || !isText(row?.correctAnswer)) continue
    const topic = topics.get(key(row.topic))
    if (!topic) continue
    const correct = row.correctAnswer.trim()
    const wrong = [...new Set(list(row.wrongAnswers).filter(isText).map((w) => w.trim()))]
      .filter((w) => key(w) !== key(correct))
      .slice(0, 3)
    if (wrong.length < 3 || seen.has(key(row.question))) continue
    const n = counts.get(topic.topic) ?? 0
    if (n >= perTopic) continue
    counts.set(topic.topic, n + 1)
    seen.add(key(row.question))
    rows.push({ topic: topic.topic, question: row.question.trim(), correctAnswer: correct, wrongAnswers: wrong })
  }
  if (rows.length === 0) throw new BadOutput('no usable question rows')
  return { rows }
}

// ---------- The actions ----------

interface ActionSpec<Input> {
  read: (body: Record<string, unknown>) => Input
  schema: Record<string, unknown>
  check: (data: unknown, input: Input) => unknown
  maxTokens: number
}

function readFlashcardInput(body: Record<string, unknown>): FlashcardInput {
  const topics = list(body.topics).flatMap((t) => {
    const row = readTopic(t)
    if (!row) return []
    return [{ ...row, existingQuestions: list((t as Record<string, unknown>).existingQuestions).filter(isText) }]
  })
  if (topics.length === 0) throw new BadInput('This folder has no study content yet.')
  return { className: text(body.className, 'Untitled class'), folderName: text(body.folderName, 'Untitled folder'), topics }
}

function readLessonExtra(body: Record<string, unknown>): LessonExtraInput {
  const topic = readTopic(body.topic)
  if (!topic) throw new BadInput('The topic is missing.')
  return {
    className: text(body.className, 'Untitled class'),
    topic,
    lessonText: text(body.lessonText),
    previous: list(body.previous).filter(isText),
  }
}

const buildTopicTable: ActionSpec<BuildTopicTableInput> = {
  read: (body) => {
    const files = list(body.files)
      .map((f) => f as Record<string, unknown>)
      .filter((f) => isText(f?.name) && isText(f?.text))
      .map((f) => ({ name: String(f.name), text: String(f.text) }))
    const topicsWanted = isText(body.topicsWanted) ? body.topicsWanted.trim().slice(0, 4000) : ''
    if (files.length === 0 && !topicsWanted) throw new BadInput('This folder has no text to read.')
    return {
      className: text(body.className, 'Untitled class'),
      folderName: text(body.folderName, 'Untitled folder'),
      files,
      existingTopics: list(body.existingTopics).flatMap((t) => readTopic(t) ?? []),
      courseDescription: isText(body.courseDescription) ? body.courseDescription.trim().slice(0, 20000) : '',
      topicsWanted,
    }
  },
  schema: obj({
    topics: { type: 'array', items: obj({ topic: str, sourceFiles: str, courseContent: str, explanation: str }) },
  }),
  check: (data) => {
    const seen = new Set<string>()
    const topics = []
    for (const t of list((data as { topics?: unknown })?.topics)) {
      const row = t as Record<string, unknown>
      if (!isText(row?.topic) || !isText(row?.courseContent) || !isText(row?.explanation)) continue
      if (seen.has(key(row.topic))) continue
      seen.add(key(row.topic))
      topics.push({
        topic: row.topic.trim(),
        sourceFiles: text(row.sourceFiles),
        courseContent: row.courseContent.trim(),
        explanation: row.explanation.trim(),
      })
    }
    if (topics.length === 0) throw new BadOutput('no usable topics')
    return { topics }
  },
  maxTokens: 64000,
}

const generateLesson: ActionSpec<LessonInput> = {
  read: (body) => {
    const topic = readTopic(body.topic)
    if (!topic) throw new BadInput('The topic is missing.')
    const questions = list(body.questions)
      .map((q) => q as Record<string, unknown>)
      .filter((q) => isText(q?.question))
      .map((q) => ({ question: String(q.question), correctAnswer: text(q.correctAnswer) }))
    return { className: text(body.className, 'Untitled class'), topic, questions }
  },
  schema: obj({ explanation: str, steps: stepsSchema, practiceQuestion: obj({ question: str, answer: str }) }),
  check: (data) => {
    const d = data as Record<string, unknown>
    const practice = d?.practiceQuestion as Record<string, unknown>
    if (!isText(d?.explanation)) throw new BadOutput('lesson has no explanation')
    return {
      lesson: {
        explanation: d.explanation.trim(),
        steps: cleanSteps(d.steps),
        practiceQuestion:
          isText(practice?.question) && isText(practice?.answer)
            ? { question: practice.question.trim(), answer: practice.answer.trim() }
            : null,
      },
    }
  },
  maxTokens: 32000,
}

// Each action's spec takes exactly the input its prompt in prompts.ts takes.
const actions: { [A in ActionName]: ActionSpec<Parameters<(typeof prompts)[A]['user']>[0]> } = {
  buildTopicTable,
  generateFlashcards: {
    read: readFlashcardInput,
    schema: questionRowsSchema,
    check: (data, input: FlashcardInput) => cleanRows(data, input, 5),
    maxTokens: 64000,
  },
  addMoreFlashcards: {
    read: readFlashcardInput,
    schema: questionRowsSchema,
    check: (data, input: FlashcardInput) => cleanRows(data, input, 3),
    maxTokens: 64000,
  },
  generateLesson,
  generateAnotherQuestionInLesson: {
    read: readLessonExtra,
    schema: obj({ question: str, answer: str }),
    check: (data) => {
      const d = data as Record<string, unknown>
      if (!isText(d?.question) || !isText(d?.answer)) throw new BadOutput('no question and answer')
      return { practiceQuestion: { question: d.question.trim(), answer: d.answer.trim() } }
    },
    maxTokens: 16000,
  },
  generateNewExampleForLesson: {
    read: readLessonExtra,
    schema: obj({ title: str, steps: stepsSchema }),
    check: (data) => {
      const d = data as Record<string, unknown>
      return { example: { title: text(d?.title, 'New example'), steps: cleanSteps(d?.steps) } }
    },
    maxTokens: 32000,
  },
}

// ---------- Handler ----------

export async function POST(request: Request): Promise<Response> {
  try {
    const profile = await authenticate(request)
    if (profile instanceof Response) return profile
    if (!process.env.ANTHROPIC_API_KEY) {
      throw new ConfigError('ANTHROPIC_API_KEY is not set on the server.')
    }

    let body: Record<string, unknown>
    try {
      body = (await request.json()) as Record<string, unknown>
    } catch {
      return json({ error: 'The request was not valid.' }, 400)
    }

    const action = body.action as ActionName
    if (!(action in actions)) return json({ error: 'Unknown action.' }, 400)
    const spec = actions[action] as unknown as ActionSpec<unknown>
    const prompt = prompts[action] as unknown as { system: string; user: (input: unknown) => string }
    const input = spec.read(body)
    const userMessage = prompt.user(input)

    // Refuse if the balance can't cover the most this request could cost
    // (about 3 characters per token in, the full output allowance out).
    const worstCase = creditsFor(Math.ceil((prompt.system.length + userMessage.length) / 3), spec.maxTokens)
    if (profile.credits < worstCase) {
      return json(
        {
          error: `Not enough credits. This can use up to ${worstCase.toFixed(1)} credits and you have ${Math.max(0, profile.credits).toFixed(1)}.`,
          credits: profile.credits,
        },
        402,
      )
    }

    // Reads ANTHROPIC_API_KEY. An API key that isn't tied to one workspace
    // must say which workspace to use: set ANTHROPIC_WORKSPACE_ID in Vercel.
    const workspace = workspaceId()
    const client = new Anthropic(workspace ? { defaultHeaders: { 'anthropic-workspace-id': workspace } } : {})
    const message = await client.messages
      .stream({
        model: MODEL,
        max_tokens: spec.maxTokens,
        system: prompt.system,
        messages: [{ role: 'user', content: userMessage }],
        output_config: { effort: EFFORT, format: { type: 'json_schema', schema: spec.schema } },
      })
      .finalMessage()

    // Claude has done the work, so it is paid for whatever happens next.
    const credits = await spendCredits(profile, action, message.usage.input_tokens, message.usage.output_tokens)

    if (message.stop_reason === 'refusal') {
      return json({ error: 'Claude declined to work with this content.', credits }, 422)
    }
    if (message.stop_reason === 'max_tokens') {
      return json({ error: 'The answer was too long to finish. Try a folder with less content.', credits }, 502)
    }

    const output = message.content
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('')

    let data: unknown
    try {
      data = JSON.parse(output)
    } catch {
      throw new BadOutput('response was not JSON')
    }
    return json({ ...(spec.check(data, input) as object), credits })
  } catch (e) {
    if (e instanceof BadInput) return json({ error: e.message }, 400)
    if (e instanceof ConfigError) return json({ error: `Server setup problem: ${e.message}` }, 500)
    if (e instanceof BadOutput) {
      return json({ error: `Claude’s answer wasn’t in the expected format (${e.message}). Try again.` }, 502)
    }
    // Any error about the workspace: say whether the ID reached this
    // deployment, and pass on Anthropic's own reason.
    if (e instanceof Anthropic.APIError && /workspace/i.test(apiMessage(e))) {
      const id = workspaceId()
      return json(
        {
          error: id
            ? `Server setup problem: Anthropic didn’t accept the workspace ID in ANTHROPIC_WORKSPACE_ID (${id.slice(0, 10)}…). Anthropic said: “${apiMessage(e)}” Check that the ID is copied exactly from the Anthropic Console, that it’s the workspace your API key belongs to, then redeploy.`
            : 'Server setup problem: the Anthropic API key isn’t tied to a workspace, and ANTHROPIC_WORKSPACE_ID isn’t set on this deployment. If you just added it in Vercel, redeploy (Deployments → ⋯ → Redeploy) so this deployment can see it. Or use an API key created inside a workspace.',
        },
        500,
      )
    }
    if (e instanceof Anthropic.AuthenticationError) {
      return json({ error: 'Server setup problem: ANTHROPIC_API_KEY was rejected.' }, 500)
    }
    if (e instanceof Anthropic.RateLimitError) {
      return json({ error: 'Claude is busy right now. Wait a minute and try again.' }, 429)
    }
    if (e instanceof Anthropic.BadRequestError) {
      return json({ error: `Claude couldn’t take this request: ${apiMessage(e)}` }, 400)
    }
    if (e instanceof Anthropic.APIError) {
      return json({ error: 'Claude had a problem answering. Try again in a moment.' }, 502)
    }
    console.error(e)
    return json({ error: 'Something went wrong on the server. Try again.' }, 500)
  }
}
