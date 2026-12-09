const STRIPES = [
  '#5c6b7a',
  '#e23b4a',
  '#f07a1a',
  '#e2b30a',
  '#7cb342',
  '#12a06a',
  '#00a3c4',
  '#3a7bd5',
  '#5b5bd6',
  '#9b4dca',
  '#d63a88',
  '#e85d4c',
  '#0f766e',
  '#7a3e12',
]

const AVATARS = [
  '#0e8f6e',
  '#ef4b3f',
  '#e0a106',
  '#3a6fe0',
  '#c43b8c',
  '#6d4ad4',
  '#148a9a',
  '#d4652f',
  '#2f9e44',
  '#d6336c',
  '#5c7cfa',
  '#f76707',
]

export function stripe(value: number): string {
  return STRIPES[value] ?? STRIPES[0]
}

export function avatarColor(index: number): string {
  return AVATARS[index % AVATARS.length]
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).slice(0, 2)
  const letters = parts.map((part) => Array.from(part)[0] ?? '').join('')
  return letters.toUpperCase() || '?'
}

export function esc(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case '&':
        return '&amp;'
      case '<':
        return '&lt;'
      case '>':
        return '&gt;'
      case '"':
        return '&quot;'
      default:
        return '&#39;'
    }
  })
}

export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  if (names.length === 2) return `${names[0]} and ${names[1]}`
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`
}

export function gapLabel(gap: number): string {
  if (gap > 0) return `${gap} to go`
  if (gap === 0) return 'On the target'
  return `${Math.abs(gap)} past`
}

export function percent(rate: number): string {
  return `${Math.round(rate * 100)}%`
}

export function formatWhen(timestamp: number): string {
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(timestamp)
}
