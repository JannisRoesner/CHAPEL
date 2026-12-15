/** Auswählbare Bereiche einer Sicherung. Elementtypen sind immer enthalten. */
export const BACKUP_PARTS = ['library', 'templates', 'services', 'users', 'branding'] as const

export type BackupPart = typeof BACKUP_PARTS[number]

export const BACKUP_PART_INFO: Record<BackupPart, { label: string, description: string }> = {
  library: {
    label: 'Bibliothek mit Audiodateien',
    description: 'Alle Aufnahmen: Originale, lautstärke-angeglichene Fassungen und Tempo-Varianten'
  },
  templates: {
    label: 'Vorlagen',
    description: 'Gottesdienst-Vorlagen mit ihren Schritten'
  },
  services: {
    label: 'Gottesdienste',
    description: 'Alle Gottesdienste mit Ablauf und Liedauswahl'
  },
  users: {
    label: 'Benutzerkonten',
    description: 'Namen, E-Mail-Adressen, Rollen und verschlüsselte Passwörter (Passwort-Hashes)'
  },
  branding: {
    label: 'Branding und Rechtstexte',
    description: 'Logo, Copyright-Hinweis, Impressum und Datenschutz'
  }
}

export function isBackupPart(value: unknown): value is BackupPart {
  return typeof value === 'string' && (BACKUP_PARTS as readonly string[]).includes(value)
}

/** Kommagetrennte Liste → gültige Bereiche (leer/fehlend = alle) */
export function parseBackupParts(value: unknown): BackupPart[] {
  if (typeof value !== 'string' || !value.trim()) return [...BACKUP_PARTS]
  const parts = value.split(',').map(s => s.trim()).filter(isBackupPart)
  return BACKUP_PARTS.filter(p => parts.includes(p))
}
