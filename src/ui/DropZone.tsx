import { useRef, useState } from 'react'
import type { ChangeEvent, DragEvent, KeyboardEvent } from 'react'
import './ui.css'

interface DropZoneProps {
  onFiles(files: File[]): void
  hasContent: boolean
}

// full-area hit target doubles as a button so keyboard users can open the picker without a mouse
export function DropZone({ onFiles, hasContent }: DropZoneProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [isDragging, setIsDragging] = useState(false)

  function openPicker() {
    inputRef.current?.click()
  }

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      openPicker()
    }
  }

  function handleDragOver(e: DragEvent<HTMLDivElement>) {
    e.preventDefault()
    setIsDragging(true)
  }

  function handleDragLeave(e: DragEvent<HTMLDivElement>) {
    e.preventDefault()
    setIsDragging(false)
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault()
    setIsDragging(false)
    const files = Array.from(e.dataTransfer.files)
    if (files.length > 0) onFiles(files)
  }

  function handleInputChange(e: ChangeEvent<HTMLInputElement>) {
    const files = e.target.files ? Array.from(e.target.files) : []
    if (files.length > 0) onFiles(files)
    e.target.value = '' // allow re-selecting the same file later
  }

  const className = [
    'dropzone',
    hasContent ? 'dropzone-compact' : 'dropzone-hero',
    isDragging ? 'dropzone-dragging' : '',
  ].filter(Boolean).join(' ')

  return (
    <div
      className={className}
      role="button"
      tabIndex={0}
      aria-label={hasContent ? 'Add more photos or audio' : 'Drop photos and a song, or click to browse'}
      onClick={openPicker}
      onKeyDown={handleKeyDown}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/*,audio/*"
        multiple
        className="dropzone-input"
        tabIndex={-1}
        aria-hidden="true"
        onChange={handleInputChange}
      />
      {hasContent ? (
        <div className="dropzone-compact-content">
          <span className="dropzone-icon" aria-hidden="true">+</span>
          <span>Add more photos or audio</span>
        </div>
      ) : (
        <div className="dropzone-hero-content">
          <span className="dropzone-icon dropzone-icon-lg" aria-hidden="true">+</span>
          <p className="dropzone-title">Drop photos and a song</p>
          <p className="dropzone-subtitle">or click to browse - mp3, m4a, wav, jpg, png</p>
        </div>
      )}
    </div>
  )
}
