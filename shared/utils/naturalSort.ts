const nameCollator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' })

/** Natürliche Sortierung: „2. Advent“ vor „10. Sonntag“, Groß/klein egal */
export function compareNames(a: string, b: string): number {
  return nameCollator.compare(a, b)
}
