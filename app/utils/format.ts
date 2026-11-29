import type { TrackCategory, TrackDto } from '#shared/types/chapel'

export function formatDuration(ms: number | null | undefined): string {
  if (!ms || ms <= 0) return '–'
  const totalSeconds = Math.floor(ms / 1000)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${seconds.toString().padStart(2, '0')}`
}

export function formatServiceDate(iso: string): string {
  return new Date(iso).toLocaleDateString('de-DE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  })
}

export function versesLabel(verses: number): string {
  return verses === 1 ? '1 Strophe' : `${verses} Strophen`
}

/** Elementtyp zum Schlüssel (aus dem Store; vor dem Laden die Grundtypen). */
export function elementType(kind: string) {
  return useElementTypesStore().get(kind)
}

/** CSS-Farbwert der Typfarbe, z. B. für Streifen und Tönung (`--type`) */
export function typeColorVar(kind: string): string {
  const color = elementType(kind).color
  return color === 'neutral' ? 'var(--ui-text-muted)' : `var(--ui-${color})`
}

export function isFixedKind(kind: string): boolean {
  return elementType(kind).fixed
}

export function kindLabel(kind: string): string {
  return elementType(kind).label
}

export function categoryLabel(category: TrackCategory): string {
  return elementType(category).label
}

export function categoryColor(category: TrackCategory) {
  return elementType(category).color
}

/** Symbol nur für Zusatztypen, damit Lied/Liturgie ruhig bleiben */
export function categoryIcon(category: TrackCategory) {
  const type = elementType(category)
  return type.builtin ? undefined : type.icon
}

const titleCollator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' })

/**
 * Anzeige-Reihenfolge der Bibliothek: nach Elementtyp gruppiert (Reihenfolge aus den
 * Einstellungen), innerhalb eines Typs alphabetisch, wenn der Typ das vorsieht –
 * sonst bleibt die bisherige Reihenfolge (zuletzt geändert zuerst).
 */
export function sortTracksForDisplay(list: TrackDto[]): TrackDto[] {
  const store = useElementTypesStore()
  const order = new Map(store.types.map((t, i) => [t.key, i]))
  return list
    .map((track, index) => ({ track, index }))
    .sort((a, b) => {
      const ta = order.get(a.track.category) ?? Number.MAX_SAFE_INTEGER
      const tb = order.get(b.track.category) ?? Number.MAX_SAFE_INTEGER
      if (ta !== tb) return ta - tb
      if (store.get(a.track.category).sortAlphabetically) {
        const byTitle = titleCollator.compare(a.track.title, b.track.title)
        if (byTitle !== 0) return byTitle
      }
      return a.index - b.index
    })
    .map(e => e.track)
}
