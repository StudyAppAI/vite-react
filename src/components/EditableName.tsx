import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { flushSync } from 'react-dom'

interface Props {
  value: string
  onSave: (name: string) => Promise<void> | void
  // What is being renamed, for screen readers, e.g. "class", "folder".
  what: string
  className?: string
  // Return false to ignore a tap (e.g. right after a drag).
  canEdit?: () => boolean
  // When set, a single tap opens the item, and a double tap edits the name.
  // Without it, a single tap edits the name.
  onOpen?: () => void
  // Also edit the name by pressing and holding it (iPhone). Leave off where
  // press and hold already does something else, such as moving a class.
  holdToEdit?: boolean
}

// Two taps within this time count as a double tap.
const DOUBLE_TAP_MS = 300
// Pressing this long counts as press and hold.
const HOLD_MS = 500

// A name that can be renamed in place. Editing turns it into a text box with
// the name selected; Return or tapping away saves, Escape cancels.
export default function EditableName({
  value,
  onSave,
  what,
  className = 'editable-name',
  canEdit,
  onOpen,
  holdToEdit = false,
}: Props) {
  const [editing, setEditing] = useState(false)
  const [holding, setHolding] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const openTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const holdTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const held = useRef(false)
  const pressStart = useRef({ x: 0, y: 0 })

  useEffect(
    () => () => {
      clearTimeout(openTimer.current)
      clearTimeout(holdTimer.current)
    },
    [],
  )

  // Must run inside a tap so the iPhone keyboard opens.
  const startEditing = () => {
    if (canEdit && !canEdit()) return
    clearTimeout(openTimer.current)
    openTimer.current = undefined
    flushSync(() => setEditing(true))
    input.current?.focus()
    input.current?.select()
  }

  const onClick = () => {
    if (held.current) {
      held.current = false // the end of a press and hold, already handled
      return
    }
    if (!onOpen) {
      startEditing()
      return
    }
    if (openTimer.current) {
      startEditing() // second tap: double tap
      return
    }
    openTimer.current = setTimeout(() => {
      openTimer.current = undefined
      if (!canEdit || canEdit()) onOpen()
    }, DOUBLE_TAP_MS)
  }

  // Press and hold: after HOLD_MS the name is marked; lifting the finger
  // starts editing (lifting is a tap, so the keyboard can open).
  const onPointerDown = (e: PointerEvent) => {
    if (!holdToEdit || e.pointerType === 'mouse') return
    held.current = false
    pressStart.current = { x: e.clientX, y: e.clientY }
    clearTimeout(holdTimer.current)
    holdTimer.current = setTimeout(() => {
      held.current = true
      setHolding(true)
      navigator.vibrate?.(10)
    }, HOLD_MS)
  }

  const onPointerMove = (e: PointerEvent) => {
    if (Math.hypot(e.clientX - pressStart.current.x, e.clientY - pressStart.current.y) > 10) {
      clearTimeout(holdTimer.current) // scrolling, not holding
    }
  }

  const onPointerUp = () => {
    clearTimeout(holdTimer.current)
    if (held.current) {
      setHolding(false)
      startEditing()
    }
  }

  const onPointerCancel = () => {
    clearTimeout(holdTimer.current)
    held.current = false
    setHolding(false)
  }

  const save = async (text: string) => {
    setEditing(false)
    const name = text.trim()
    if (name && name !== value) await onSave(name)
  }

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') e.currentTarget.blur()
    if (e.key === 'Escape') {
      e.currentTarget.value = value
      e.currentTarget.blur()
    }
  }

  if (editing) {
    return (
      <input
        ref={input}
        className="name-input"
        defaultValue={value}
        aria-label={`${what[0].toUpperCase()}${what.slice(1)} name`}
        enterKeyHint="done"
        autoComplete="off"
        onBlur={(e) => save(e.currentTarget.value)}
        onKeyDown={onKey}
        onPointerDown={(e) => e.stopPropagation()}
      />
    )
  }

  const hint = onOpen
    ? holdToEdit
      ? 'Tap to open. Double-tap or press and hold to rename.'
      : 'Tap to open. Double-tap to rename.'
    : 'Tap to rename'

  return (
    <button
      type="button"
      className={`${className} ${holding ? 'holding' : ''}`}
      title={hint}
      aria-label={onOpen ? `Open ${value}` : `Rename ${value}`}
      onClick={onClick}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onContextMenu={(e) => holdToEdit && e.preventDefault()}
    >
      {value}
    </button>
  )
}
