import { memo } from 'react'
import type { KeyboardEvent } from 'react'
import type { CutSpeed } from '../types'
import './ui.css'

interface SpeedSliderProps {
  value: CutSpeed
  onChange(v: CutSpeed): void
}

const OPTIONS: { value: CutSpeed; label: string }[] = [
  { value: 'chill', label: 'chill' },
  { value: 'normal', label: 'normal' },
  { value: 'hype', label: 'hype' },
]

export const SpeedSlider = memo(function SpeedSlider({ value, onChange }: SpeedSliderProps) {
  const index = OPTIONS.findIndex((o) => o.value === value)

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault()
      onChange(OPTIONS[Math.min(index + 1, OPTIONS.length - 1)].value)
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault()
      onChange(OPTIONS[Math.max(index - 1, 0)].value)
    }
  }

  return (
    <div className="speed-slider" role="radiogroup" aria-label="Cut speed" onKeyDown={handleKeyDown}>
      {OPTIONS.map((option) => {
        const selected = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            className={`speed-slider-option${selected ? ' speed-slider-option-selected' : ''}`}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
})
