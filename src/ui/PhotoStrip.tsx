import { useState } from 'react'
import type { DragEvent, KeyboardEvent } from 'react'
import './ui.css'

interface Photo {
  id: string
  url: string
}

interface PhotoStripProps {
  photos: Photo[]
  onReorder(from: number, to: number): void
  onRemove(id: string): void
}

export function PhotoStrip({ photos, onReorder, onRemove }: PhotoStripProps) {
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [overIndex, setOverIndex] = useState<number | null>(null)

  function handleDragStart(index: number) {
    return (e: DragEvent<HTMLDivElement>) => {
      setDragIndex(index)
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('text/plain', String(index)) // firefox refuses to drag without payload data
    }
  }

  function handleDragOver(index: number) {
    return (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault()
      if (dragIndex === null) return
      setOverIndex(index)
    }
  }

  function handleDrop(index: number) {
    return (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault()
      if (dragIndex !== null && dragIndex !== index) onReorder(dragIndex, index)
      setDragIndex(null)
      setOverIndex(null)
    }
  }

  function handleDragEnd() {
    setDragIndex(null)
    setOverIndex(null)
  }

  function handleKeyDown(index: number) {
    return (e: KeyboardEvent<HTMLDivElement>) => {
      if (!e.shiftKey) return
      if (e.key === 'ArrowLeft' && index > 0) {
        e.preventDefault()
        onReorder(index, index - 1)
      } else if (e.key === 'ArrowRight' && index < photos.length - 1) {
        e.preventDefault()
        onReorder(index, index + 1)
      }
    }
  }

  return (
    <div className="photo-strip" role="list" aria-label="Photo order">
      {photos.map((photo, index) => {
        const isDropTarget = dragIndex !== null && overIndex === index && dragIndex !== index
        const dropSide = isDropTarget && dragIndex !== null ? (dragIndex < index ? 'after' : 'before') : null
        const className = [
          'photo-thumb',
          dragIndex === index ? 'photo-thumb-dragging' : '',
          dropSide === 'before' ? 'photo-thumb-drop-before' : '',
          dropSide === 'after' ? 'photo-thumb-drop-after' : '',
        ].filter(Boolean).join(' ')

        return (
          <div
            key={photo.id}
            role="listitem"
            className={className}
            draggable
            tabIndex={0}
            aria-label={`Photo ${index + 1} of ${photos.length}. Shift plus arrow keys to move.`}
            onDragStart={handleDragStart(index)}
            onDragOver={handleDragOver(index)}
            onDrop={handleDrop(index)}
            onDragEnd={handleDragEnd}
            onKeyDown={handleKeyDown(index)}
          >
            <img src={photo.url} alt="" className="photo-thumb-img" draggable={false} />
            <button
              type="button"
              className="photo-thumb-remove"
              aria-label={`Remove photo ${index + 1}`}
              onClick={(e) => {
                e.stopPropagation()
                onRemove(photo.id)
              }}
            >
              x
            </button>
          </div>
        )
      })}
    </div>
  )
}
