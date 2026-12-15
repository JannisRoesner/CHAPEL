import { existsSync } from 'node:fs'
import { copyFile, mkdir, readdir, rename, rm, stat, unlink } from 'node:fs/promises'
import { join } from 'node:path'

import { eq, getTableColumns, getTableName, isNotNull, sql, type Table } from 'drizzle-orm'

import { BACKUP_PARTS, type BackupPart } from '#shared/constants/backup'

import { schema, useDb, type DbTransaction } from '../database'

/**
 * Sicherung als ZIP: `backup.json` (Tabellen der gewählten Bereiche) plus Audiodateien (Originale,
 * lautheits-angeglichene Fassungen, Tempo-Varianten) und Branding-Dateien. Elementtypen sind immer
 * enthalten. Die Wiederherstellung ersetzt genau die Bereiche, die in der Sicherung enthalten sind;
 * Verweise zwischen ersetzten und behaltenen Bereichen werden über den Dateihash (Aufnahmen) bzw.
 * den Namen (Vorlagen) neu zugeordnet.
 */

export const BACKUP_FORMAT = 'chapel.backup'
export const BACKUP_FORMAT_VERSION = 1

/** Reihenfolge = Einfügereihenfolge (Fremdschlüssel) */
const TABLES = {
  users: schema.users,
  elementTypes: schema.elementTypes,
  categories: schema.categories,
  appSettings: schema.appSettings,
  tracks: schema.tracks,
  serviceTypes: schema.serviceTypes,
  serviceTypeItems: schema.serviceTypeItems,
  services: schema.services,
  serviceItems: schema.serviceItems
} as const satisfies Record<string, Table>

type TableName = keyof typeof TABLES
type Row = Record<string, unknown>

const PART_TABLES: Record<BackupPart, TableName[]> = {
  library: ['categories', 'tracks'],
  templates: ['serviceTypes', 'serviceTypeItems'],
  services: ['services', 'serviceItems'],
  users: ['users'],
  branding: ['appSettings']
}

/** Tabellen mit fortlaufender ID (Sequenz nach dem Einfügen nachziehen) */
const SERIAL_TABLES = new Set<TableName>(['users', 'categories', 'tracks', 'serviceTypes', 'serviceTypeItems', 'services', 'serviceItems'])

export interface BackupFile {
  format: typeof BACKUP_FORMAT
  formatVersion: number
  exportedAt: string
  renderProfile: string
  /** Enthaltene Bereiche (fehlt = alle) */
  parts?: BackupPart[]
  counts: Partial<Record<TableName, number>>
  /** Verweise, deren Datei beim Sichern fehlte */
  missingFiles: string[]
  tables: Partial<Record<TableName, Row[]>>
  /** Zum Neuzuordnen, wenn Bibliothek bzw. Vorlagen nicht mitgesichert wurden */
  refs?: {
    tracks?: Array<{ id: number, fileHash: string }>
    serviceTypes?: Array<{ id: number, name: string }>
  }
}

export interface BackupSummary {
  parts: BackupPart[]
  /** Benutzer wurden ersetzt → neu anmelden */
  relogin: boolean
  elementTypes: number
  tracks: number
  serviceTypes: number
  services: number
  users: number
  audioFiles: number
}

function audioKeys(tracks: Row[]) {
  const keys = new Set<string>()
  for (const t of tracks) {
    if (typeof t.storageKey === 'string') keys.add(t.storageKey)
    if (typeof t.renderedStorageKey === 'string') keys.add(t.renderedStorageKey)
  }
  return keys
}

async function brandingFiles(): Promise<string[]> {
  try {
    const entries = await readdir(getBrandingStoragePath(), { withFileTypes: true })
    return entries.filter(e => e.isFile()).map(e => e.name)
  } catch {
    return []
  }
}

/** Erzeugt die Sicherung der gewählten Bereiche als ZIP-Stream. */
export async function createBackupZip(parts: BackupPart[] = [...BACKUP_PARTS]) {
  const db = useDb()
  const has = (p: BackupPart) => parts.includes(p)
  const tableNames: TableName[] = ['elementTypes', ...parts.flatMap(p => PART_TABLES[p])]

  const tables: BackupFile['tables'] = {}
  for (const name of tableNames) {
    tables[name] = await db.select().from(TABLES[name] as Table) as Row[]
  }

  const refs: NonNullable<BackupFile['refs']> = {}
  if (!has('library') && (has('templates') || has('services'))) {
    refs.tracks = await db.select({ id: schema.tracks.id, fileHash: schema.tracks.fileHash }).from(schema.tracks)
  }
  if (!has('templates') && has('services')) {
    refs.serviceTypes = await db.select({ id: schema.serviceTypes.id, name: schema.serviceTypes.name }).from(schema.serviceTypes)
  }

  const sources: ZipSource[] = []
  const missingFiles: string[] = []
  if (has('library')) {
    for (const key of [...audioKeys(tables.tracks ?? [])].sort()) {
      const path = getAudioFilePath(key)
      try {
        const { size } = await stat(path)
        sources.push({ name: `audio/${key}`, source: path, size })
      } catch {
        missingFiles.push(`audio/${key}`)
      }
    }
  }
  if (has('branding')) {
    for (const name of await brandingFiles()) {
      const path = getBrandingFilePath(name)
      sources.push({ name: `branding/${name}`, source: path, size: (await stat(path)).size })
    }
  }

  const backup: BackupFile = {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    renderProfile: RENDER_PROFILE,
    parts,
    counts: Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length])),
    missingFiles,
    tables,
    refs
  }
  const json = Buffer.from(JSON.stringify(backup, null, 2), 'utf8')
  sources.unshift({ name: 'backup.json', source: json, size: json.length })
  return createZipStream(sources)
}

/** Nur bekannte Spalten übernehmen, Zeitstempel zurück in Date wandeln. */
function toRow(table: Table, raw: Row) {
  const row: Row = {}
  for (const [prop, column] of Object.entries(getTableColumns(table))) {
    if (!(prop in raw)) continue
    const value = raw[prop]
    row[prop] = value != null && column.dataType === 'date' ? new Date(value as string) : value
  }
  return row
}

function parseBackup(data: Buffer): BackupFile & { parts: BackupPart[] } {
  let backup: BackupFile
  try {
    backup = JSON.parse(data.toString('utf8'))
  } catch {
    throw new Error('backup.json ist beschädigt')
  }
  if (backup?.format !== BACKUP_FORMAT || typeof backup.tables !== 'object' || !backup.tables) {
    throw new Error('Keine CHAPEL-Sicherung')
  }
  if (backup.formatVersion > BACKUP_FORMAT_VERSION) {
    throw new Error('Die Sicherung stammt aus einer neueren CHAPEL-Version – bitte CHAPEL zuerst aktualisieren')
  }
  const parts = Array.isArray(backup.parts) ? BACKUP_PARTS.filter(p => backup.parts!.includes(p)) : [...BACKUP_PARTS]
  const expected: TableName[] = ['elementTypes', ...parts.flatMap(p => PART_TABLES[p])]
  for (const name of expected) {
    const rows = backup.tables[name]
    if (rows != null && !Array.isArray(rows)) throw new Error(`Tabelle ${name} ist beschädigt`)
    backup.tables[name] = rows ?? []
  }
  if (parts.includes('users') && !backup.tables.users!.some(u => u.role === 'admin')) {
    throw new Error('Die Sicherung enthält keinen Administrator')
  }
  return { ...backup, parts }
}

async function insertRows(tx: DbTransaction, table: Table, rows: Row[]) {
  for (let i = 0; i < rows.length; i += 500) {
    await tx.insert(table).values(rows.slice(i, i + 500) as never)
  }
}

/** Ersetzt die Tabellen der enthaltenen Bereiche und ordnet Verweise neu zu. */
async function replaceData(tx: DbTransaction, backup: BackupFile & { parts: BackupPart[] }) {
  const has = (p: BackupPart) => backup.parts.includes(p)
  const t = backup.tables

  // Elementtypen: ergänzen bzw. aktualisieren, vorhandene eigene Typen bleiben
  for (const raw of t.elementTypes ?? []) {
    const row = toRow(schema.elementTypes, raw) as typeof schema.elementTypes.$inferInsert
    if (!row.key) continue
    const { key: _key, ...rest } = row
    await tx.insert(schema.elementTypes).values(row).onConflictDoUpdate({ target: schema.elementTypes.key, set: rest })
  }

  // Verweise behaltener Bereiche vor dem Löschen merken
  const oldTrackHash = has('library')
    ? new Map((await tx.select({ id: schema.tracks.id, hash: schema.tracks.fileHash }).from(schema.tracks)).map(r => [r.id, r.hash]))
    : null
  const keptTemplateItems = has('library') && !has('templates')
    ? await tx.select({ id: schema.serviceTypeItems.id, ref: schema.serviceTypeItems.defaultTrackId }).from(schema.serviceTypeItems).where(isNotNull(schema.serviceTypeItems.defaultTrackId))
    : []
  const keptServiceItems = has('library') && !has('services')
    ? await tx.select({ id: schema.serviceItems.id, ref: schema.serviceItems.trackId }).from(schema.serviceItems).where(isNotNull(schema.serviceItems.trackId))
    : []
  const oldTemplateName = has('templates') && !has('services')
    ? new Map((await tx.select({ id: schema.serviceTypes.id, name: schema.serviceTypes.name }).from(schema.serviceTypes)).map(r => [r.id, r.name]))
    : null
  const keptServices = oldTemplateName
    ? await tx.select({ id: schema.services.id, ref: schema.services.serviceTypeId }).from(schema.services).where(isNotNull(schema.services.serviceTypeId))
    : []

  // Löschen (abhängige Tabellen zuerst; Fremdschlüssel setzen Verweise auf NULL)
  if (has('services')) {
    await tx.delete(schema.serviceItems)
    await tx.delete(schema.services)
  }
  if (has('templates')) {
    await tx.delete(schema.serviceTypeItems)
    await tx.delete(schema.serviceTypes)
  }
  if (has('library')) {
    await tx.delete(schema.tracks)
    await tx.delete(schema.categories)
  }
  if (has('users')) await tx.delete(schema.users)
  if (has('branding')) await tx.delete(schema.appSettings)

  // Verweise aus der Sicherung auf nicht mitgesicherte Bereiche → vorhandene Einträge
  const backupTrackHash = new Map((backup.refs?.tracks ?? []).map(r => [r.id, r.fileHash]))
  const targetTrackByHash = has('library')
    ? null
    : new Map((await tx.select({ id: schema.tracks.id, hash: schema.tracks.fileHash }).from(schema.tracks)).map(r => [r.hash, r.id]))
  const mapTrack = (id: unknown) => {
    if (typeof id !== 'number') return null
    if (!targetTrackByHash) return id
    const hash = backupTrackHash.get(id)
    return hash ? targetTrackByHash.get(hash) ?? null : null
  }
  const backupTemplateName = new Map((backup.refs?.serviceTypes ?? []).map(r => [r.id, r.name]))
  const targetTemplateByName = new Map<string, number>()
  if (!has('templates')) {
    for (const r of await tx.select({ id: schema.serviceTypes.id, name: schema.serviceTypes.name }).from(schema.serviceTypes)) {
      if (!targetTemplateByName.has(r.name)) targetTemplateByName.set(r.name, r.id)
    }
  }
  const mapTemplate = (id: unknown) => {
    if (typeof id !== 'number') return null
    if (has('templates')) return id
    const name = backupTemplateName.get(id)
    return name ? targetTemplateByName.get(name) ?? null : null
  }

  const transform: Partial<Record<TableName, (row: Row) => Row>> = {
    tracks: row => has('users') ? row : { ...row, createdBy: null },
    serviceTypeItems: row => ({ ...row, defaultTrackId: mapTrack(row.defaultTrackId) }),
    serviceItems: row => ({ ...row, trackId: mapTrack(row.trackId) }),
    services: row => ({ ...row, serviceTypeId: mapTemplate(row.serviceTypeId) })
  }

  // Tempo-Varianten nach ihrem Original einfügen
  t.tracks?.sort((a, b) => Number(a.parentTrackId != null) - Number(b.parentTrackId != null))

  const touched = backup.parts.flatMap(p => PART_TABLES[p])
  for (const name of Object.keys(TABLES) as TableName[]) {
    if (!touched.includes(name)) continue
    const table = TABLES[name] as Table
    const rows = (t[name] ?? []).map(raw => toRow(table, raw)).map(transform[name] ?? (r => r))
    await insertRows(tx, table, rows)
  }

  // Behaltene Bereiche auf die neuen Einträge umbiegen
  if (oldTrackHash) {
    const newTrackByHash = new Map((t.tracks ?? []).map(r => [r.fileHash as string, r.id as number]))
    const remap = (ref: number | null) => {
      const hash = ref == null ? undefined : oldTrackHash.get(ref)
      return hash ? newTrackByHash.get(hash) ?? null : null
    }
    for (const item of keptTemplateItems) {
      await tx.update(schema.serviceTypeItems).set({ defaultTrackId: remap(item.ref) }).where(eq(schema.serviceTypeItems.id, item.id))
    }
    for (const item of keptServiceItems) {
      await tx.update(schema.serviceItems).set({ trackId: remap(item.ref) }).where(eq(schema.serviceItems.id, item.id))
    }
  }
  if (oldTemplateName) {
    const newTemplateByName = new Map<string, number>()
    for (const r of t.serviceTypes ?? []) {
      if (!newTemplateByName.has(r.name as string)) newTemplateByName.set(r.name as string, r.id as number)
    }
    for (const s of keptServices) {
      const name = s.ref == null ? undefined : oldTemplateName.get(s.ref)
      await tx.update(schema.services).set({ serviceTypeId: name ? newTemplateByName.get(name) ?? null : null }).where(eq(schema.services.id, s.id))
    }
  }

  for (const name of touched) {
    if (!SERIAL_TABLES.has(name)) continue
    const table = getTableName(TABLES[name] as Table)
    await tx.execute(sql.raw(`SELECT setval(pg_get_serial_sequence('"${table}"', 'id'), COALESCE((SELECT MAX(id) FROM "${table}"), 0) + 1, false)`))
  }
}

const SAFE_NAME = /^[\w.-]+$/

/**
 * Stellt eine Sicherung aus dem hochgeladenen ZIP-Strom wieder her und ersetzt dabei die
 * enthaltenen Bereiche. Ablauf: Dateien in ein Zwischenverzeichnis entpacken und prüfen →
 * Datenbank in einer Transaktion ersetzen → Dateien übernehmen, nicht mehr benötigte löschen.
 */
export async function restoreBackup(input: AsyncIterable<Buffer | Uint8Array | string>): Promise<BackupSummary> {
  const audioDir = await ensureAudioStorage()
  const staging = join(audioDir, `.restore-${Date.now()}`)
  const stagedAudio = join(staging, 'audio')
  const stagedBranding = join(staging, 'branding')
  await mkdir(stagedAudio, { recursive: true })
  await mkdir(stagedBranding, { recursive: true })

  const received: { backup?: Buffer } = {}
  const audioFiles = new Set<string>()
  const branding: string[] = []

  await pauseTrackRenders()
  try {
    await extractZipStream(input, (entry) => {
      if (entry.name === 'backup.json') return 'memory'
      const [dir, name, ...rest] = entry.name.split('/')
      if (rest.length || !name || !SAFE_NAME.test(name) || name.startsWith('.')) return null
      if (dir === 'audio') {
        audioFiles.add(name)
        return join(stagedAudio, name)
      }
      if (dir === 'branding') {
        branding.push(name)
        return join(stagedBranding, name)
      }
      return null
    }, (_entry, data) => {
      received.backup = data
    })

    if (!received.backup) throw new Error('backup.json fehlt in der ZIP-Datei')
    const backup = parseBackup(received.backup)
    const has = (p: BackupPart) => backup.parts.includes(p)

    if (has('library')) {
      // Jede Original-Aufnahme muss vorhanden sein (in der Sicherung oder bereits auf dem Server)
      const missing = backup.tables.tracks!
        .filter(t => t.parentTrackId == null && typeof t.storageKey === 'string'
          && !audioFiles.has(t.storageKey) && !existsSync(getAudioFilePath(t.storageKey)))
        .map(t => String(t.title))
      if (missing.length) {
        throw new Error(`Audiodateien fehlen in der Sicherung: ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ' …' : ''}`)
      }
    }

    await useDb().transaction(tx => replaceData(tx, backup))

    if (has('library')) {
      // Audio liegt im selben Dateisystem → verschieben; nicht mehr verwendete Dateien entfernen
      for (const name of audioFiles) await rename(join(stagedAudio, name), getAudioFilePath(name))
      const keep = audioKeys(backup.tables.tracks!)
      for (const name of await readdir(audioDir)) {
        if (name.startsWith('.') || keep.has(name)) continue
        await unlink(getAudioFilePath(name)).catch(() => {})
      }
    }
    if (has('branding')) {
      await clearCustomLogoFiles()
      for (const name of branding) await copyFile(join(stagedBranding, name), getBrandingFilePath(name))
    }

    return {
      parts: backup.parts,
      relogin: has('users'),
      elementTypes: backup.tables.elementTypes!.length,
      tracks: backup.tables.tracks?.length ?? 0,
      serviceTypes: backup.tables.serviceTypes?.length ?? 0,
      services: backup.tables.services?.length ?? 0,
      users: backup.tables.users?.length ?? 0,
      audioFiles: audioFiles.size
    }
  } finally {
    await rm(staging, { recursive: true, force: true })
    resumeTrackRenders()
    void backfillTrackRenders().catch(error => console.error('[CHAPEL] Aufbereitung nach Wiederherstellung fehlgeschlagen:', error))
  }
}

export function backupFilename(parts: BackupPart[], date = new Date()) {
  const stamp = date.toISOString().slice(0, 16).replace('T', '_').replace(':', '-')
  const scope = parts.length === BACKUP_PARTS.length ? 'komplett' : 'teilweise'
  return `chapel-sicherung-${scope}-${stamp}.zip`
}
