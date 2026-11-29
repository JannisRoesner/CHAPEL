/** Schlüssel eines Elementtyps (Tabelle `element_types`), z. B. `songSlot`, `liturgy` */
export type ItemKind = string
/** Bibliotheks-Kategorie eines Tracks = Schlüssel eines Elementtyps */
export type TrackCategory = string

export type ElementTypeColor = 'primary' | 'secondary' | 'neutral' | 'info' | 'success' | 'warning' | 'error'

export interface ElementTypeDto {
  key: string
  label: string
  /** Vorgabe für die Bezeichnung neuer Elemente */
  defaultLabel: string
  /** true = Track steht fest in der Vorlage; false = wird pro Gottesdienst gewählt */
  fixed: boolean
  color: ElementTypeColor
  icon: string
  sortOrder: number
  /** Grundtyp (Lied, Liturgie): nicht löschbar, Verhalten fest */
  builtin: boolean
  /** Bibliothek/Track-Auswahl alphabetisch sortieren */
  sortAlphabetically: boolean
}
export type UserRole = 'admin' | 'editor'

export type { AppearanceMode, ColorSchemeId } from '#shared/constants/colorSchemes'

export interface SessionUser {
  id: number
  email: string
  name: string
  role: UserRole
  mustChangePassword: boolean
  colorScheme: import('#shared/constants/colorSchemes').ColorSchemeId
  appearanceMode: import('#shared/constants/colorSchemes').AppearanceMode
}

export interface UserDto {
  id: number
  email: string
  name: string
  role: UserRole
  mustChangePassword: boolean
  createdAt: string
}

export interface TrackDto {
  id: number
  title: string
  composer: string | null
  /** Anzahl der aufgenommenen Strophen (optional) */
  verses: number | null
  durationMs: number | null
  category: TrackCategory
  categoryId: number | null
  fileHash: string
  originalFilename: string
  mimeType: string
  fileSizeBytes: number
  parentTrackId: number | null
  playbackRate: number
  createdAt: string
  updatedAt: string
}

export interface CategoryDto {
  id: number
  name: string
  sortOrder: number
}

export interface ServiceTypeItemDto {
  id: number
  serviceTypeId: number
  position: number
  kind: ItemKind
  label: string
  defaultTrackId: number | null
  defaultTrack?: TrackDto | null
  allowFade: boolean
  allowLoop: boolean
}

export interface ServiceTypeDto {
  id: number
  name: string
  description: string | null
  items?: ServiceTypeItemDto[]
  createdAt: string
  updatedAt: string
}

export interface ServiceItemDto {
  id: number
  serviceId: number
  position: number
  kind: ItemKind
  label: string
  trackId: number | null
  track?: TrackDto | null
  allowFade: boolean
  allowLoop: boolean
}

export interface ServiceDto {
  id: number
  /** `null`, wenn die Vorlage gelöscht wurde */
  serviceTypeId: number | null
  name: string
  serviceDate: string
  notes: string | null
  serviceType?: ServiceTypeDto
  items?: ServiceItemDto[]
  createdAt: string
  updatedAt: string
}

export interface PlaylistStepDto {
  id: number
  position: number
  kind: ItemKind
  label: string
  trackId: number | null
  title: string | null
  composer: string | null
  durationMs: number | null
  playbackRate: number
  streamUrl: string | null
  verses: number | null
  /** Wiedergabe: „Ausblenden“ anbieten */
  allowFade: boolean
  /** Wiedergabe: „Wiederholen“ anbieten */
  allowLoop: boolean
}

export type ChapelEventType
  = | 'track.created'
    | 'track.updated'
    | 'track.deleted'
    | 'serviceType.created'
    | 'serviceType.updated'
    | 'serviceType.deleted'
    | 'service.created'
    | 'service.updated'
    | 'service.deleted'
    | 'elementTypes.updated'

export interface ChapelEvent {
  type: ChapelEventType
  payload: Record<string, unknown>
}

/** Offline-Paket (Container) für native Wiedergabe-Clients – siehe README, Abschnitt Offline-Pakete */
export interface PackageAudioDto {
  /** Pfad der Datei innerhalb des ZIP-Containers, z. B. audio/<sha256>.mp3 */
  file: string
  /** SHA-256 (hex) des Dateiinhalts – identisch für alle Tempo-Varianten einer Aufnahme */
  sha256: string
  mimeType: string
  sizeBytes: number
  /** Einzel-Download (authentifiziert), relativ zur Server-Basis-URL */
  url: string
}

export interface PackageStepDto {
  position: number
  kind: ItemKind
  label: string
  title: string | null
  composer: string | null
  /** Dauer bei angewendetem playbackRate */
  durationMs: number | null
  /** Tempo-Faktor, tonhöhenerhaltend anzuwenden (1 = Original) */
  playbackRate: number
  /** Anzahl der aufgenommenen Strophen, falls hinterlegt */
  verses: number | null
  /** Client soll „Ausblenden“ (Fade-out, dann Stopp) anbieten */
  allowFade: boolean
  /** Client soll „Wiederholen“ (Endlosschleife bis zum Abschalten) anbieten */
  allowLoop: boolean
  audio: PackageAudioDto | null
}

export interface PackageManifestDto {
  formatVersion: 1
  /** Inhalts-Hash – ändert sich genau dann, wenn sich der abspielbare Inhalt ändert */
  version: string
  generatedAt: string
  service: {
    id: number
    name: string
    serviceDate: string
    notes: string | null
    updatedAt: string
  }
  steps: PackageStepDto[]
  /** Summe aller (deduplizierten) Audiodateien in Bytes */
  totalAudioBytes: number
}

export interface PackageSummaryDto {
  serviceId: number
  name: string
  serviceDate: string
  version: string
  updatedAt: string
  stepCount: number
  totalAudioBytes: number
  manifestUrl: string
  downloadUrl: string
}
