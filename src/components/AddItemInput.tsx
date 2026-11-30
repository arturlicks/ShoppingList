import { useState, type FormEvent } from 'react'

interface Props {
  placeholder: string
  onAdd: (value: string) => void | Promise<unknown>
  autoFocus?: boolean
}

/** Single-line "add" field; stays focused after submit so you can type the next one. */
export function AddItemInput({ placeholder, onAdd, autoFocus }: Props) {
  const [value, setValue] = useState('')

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const v = value.trim()
    if (!v) return
    setValue('')
    void onAdd(v)
  }

  return (
    <form className="add-form" onSubmit={submit}>
      <span className="add-plus" aria-hidden="true">+</span>
      <input
        className="add-input"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        enterKeyHint="done"
        autoFocus={autoFocus}
        maxLength={500}
      />
      {value.trim() && (
        <button type="submit" className="add-button">
          Add
        </button>
      )}
    </form>
  )
}
