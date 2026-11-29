import { spawn } from 'node:child_process'
import { createReadStream, existsSync } from 'node:fs'
import { copyFile, mkdtemp, rm, stat, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

import { and, eq, isNotNull, or } from 'drizzle-orm'

import { schema, useDb } from '../database'

/**
 * Server-seitiges Vorberechnen von Tempo-Varianten.
 *
 * Statt Clients zur Laufzeit strecken zu lassen (klingt je nach Engine bei Musik schlecht),
 * erzeugt der Server pro Variante eine eigene, tonhöhenerhaltend gestreckte Datei:
 *   ffmpeg (dekodieren → WAV) → Rubber Band R3 „finer“ (`rubberband -3 --tempo X`) → ffmpeg (MP3, LAME VBR V0)
 * Bis die Datei fertig ist – oder falls das Rendern fehlschlägt bzw. die Werkzeuge fehlen –
 * gilt das bisherige Verhalten: Original-Datei + playbackRate.
 */

type TrackRow = typeof schema.tracks.$inferSelect

const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg'
const FFPROBE = process.env.FFPROBE_PATH || 'ffprobe'
const RUBBERBAND = process.env.RUBBERBAND_PATH || 'rubberband'
const RENDERED_MIME = 'audio/mpeg'
const RENDERED_EXT = 'mp3'

/** Die Variante hat eine gerenderte (und vorhandene) Datei für ihr aktuelles Tempo */
export function isRendered(track: TrackRow): boolean {
  return track.parentTrackId != null
    && track.renderStatus === 'ready'
    && !!track.renderedStorageKey
    && !!track.renderedFileHash
    && track.renderedSizeBytes != null
    && track.renderedRate != null
    && Math.abs(track.renderedRate - track.playbackRate) < 0.001
    && existsSync(getAudioFilePath(track.renderedStorageKey))
}

/** Abspielquelle eines Tracks: gerenderte Datei (Tempo 1) oder Original + Tempo */
export function trackPlayback(track: TrackRow) {
  if (isRendered(track)) {
    return {
      rendered: true,
      streamUrl: `/api/tracks/${track.id}/stream`,
      rate: 1,
      durationMs: track.renderedDurationMs ?? track.durationMs
    }
  }
  return {
    rendered: false,
    streamUrl: `/api/tracks/${track.parentTrackId ?? track.id}/stream`,
    rate: track.playbackRate,
    durationMs: track.durationMs
  }
}

function run(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    child.stdout.on('data', (d: Buffer) => (out += d.toString()))
    child.stderr.on('data', (d: Buffer) => (err = (err + d.toString()).slice(-2000)))
    child.on('error', reject)
    child.on('close', code => code === 0 ? resolve(out) : reject(new Error(`${cmd} exit ${code}: ${err.trim().split('\n').slice(-3).join(' | ')}`)))
  })
}

let toolsAvailable: Promise<boolean> | null = null

/** Prüft einmalig, ob ffmpeg, ffprobe und rubberband aufrufbar sind */
export function renderToolsAvailable(): Promise<boolean> {
  toolsAvailable ??= Promise.all([
    run(FFMPEG, ['-version']),
    run(FFPROBE, ['-version']),
    run(RUBBERBAND, ['--version'])
  ]).then(() => true, (error) => {
    console.warn(`[CHAPEL] Tempo-Varianten werden nicht vorberechnet (ffmpeg/rubberband fehlt): ${(error as Error).message}`)
    return false
  })
  return toolsAvailable
}

async function fileSha256(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

async function probeDurationMs(path: string): Promise<number | null> {
  try {
    const out = await run(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path])
    const seconds = Number.parseFloat(out.trim())
    return Number.isFinite(seconds) ? Math.round(seconds * 1000) : null
  } catch {
    return null
  }
}

/** Löscht eine Audiodatei, sofern kein Track (Original oder gerenderte Variante) sie noch nutzt */
export async function removeAudioFileIfUnused(storageKey: string | null | undefined) {
  if (!storageKey) return
  const db = useDb()
  const [used] = await db
    .select({ id: schema.tracks.id })
    .from(schema.tracks)
    .where(or(eq(schema.tracks.storageKey, storageKey), eq(schema.tracks.renderedStorageKey, storageKey)))
    .limit(1)
  if (used) return
  try {
    await unlink(getAudioFilePath(storageKey))
  } catch {
    // Datei fehlt bereits
  }
}

async function setStatus(id: number, values: Partial<typeof schema.tracks.$inferInsert>) {
  const db = useDb()
  const [row] = await db.update(schema.tracks).set(values).where(eq(schema.tracks.id, id)).returning()
  if (row) broadcastEvent({ type: 'track.updated', payload: toTrackDto(row) as unknown as Record<string, unknown> })
  return row
}

async function renderVariant(id: number) {
  const db = useDb()
  const [track] = await db.select().from(schema.tracks).where(eq(schema.tracks.id, id)).limit(1)
  if (!track?.parentTrackId || isRendered(track)) return
  const [parent] = await db.select().from(schema.tracks).where(eq(schema.tracks.id, track.parentTrackId)).limit(1)
  if (!parent) return

  const rate = track.playbackRate
  await setStatus(id, { renderStatus: 'rendering', renderError: null })

  const dir = await mkdtemp(join(tmpdir(), 'chapel-render-'))
  try {
    const decoded = join(dir, 'in.wav')
    const stretched = join(dir, 'out.wav')
    const encoded = join(dir, `out.${RENDERED_EXT}`)
    await run(FFMPEG, ['-v', 'error', '-y', '-i', getAudioFilePath(parent.storageKey), '-vn', '-c:a', 'pcm_f32le', decoded])
    await run(RUBBERBAND, ['-3', '-q', '--tempo', String(rate), decoded, stretched])
    await run(FFMPEG, ['-v', 'error', '-y', '-i', stretched, '-c:a', 'libmp3lame', '-q:a', '0', encoded])

    const hash = await fileSha256(encoded)
    const storageKey = `${hash}.${RENDERED_EXT}`
    const target = getAudioFilePath(storageKey)
    await copyFile(encoded, target)
    const { size } = await stat(target)
    const durationMs = await probeDurationMs(target)

    // Tempo zwischenzeitlich geändert? Dann verwerfen und neu einreihen
    const [current] = await db.select().from(schema.tracks).where(eq(schema.tracks.id, id)).limit(1)
    if (!current) {
      await removeAudioFileIfUnused(storageKey)
      return
    }
    if (Math.abs(current.playbackRate - rate) >= 0.001) {
      await removeAudioFileIfUnused(storageKey)
      queueVariantRender(id)
      return
    }

    const previousKey = current.renderedStorageKey
    await setStatus(id, {
      renderStatus: 'ready',
      renderError: null,
      renderedRate: rate,
      renderedStorageKey: storageKey,
      renderedFileHash: hash,
      renderedMimeType: RENDERED_MIME,
      renderedSizeBytes: size,
      renderedDurationMs: durationMs ?? (parent.durationMs ? Math.round(parent.durationMs / rate) : null),
      updatedAt: new Date()
    })
    if (previousKey && previousKey !== storageKey) await removeAudioFileIfUnused(previousKey)
    console.info(`[CHAPEL] Tempo-Variante ${id} (${Math.round(rate * 100)} %) vorberechnet`)
  } catch (error) {
    console.error(`[CHAPEL] Tempo-Variante ${id} konnte nicht vorberechnet werden:`, error)
    await setStatus(id, { renderStatus: 'failed', renderError: (error as Error).message.slice(0, 500) })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

const queue: number[] = []
let working = false

async function work() {
  if (working) return
  working = true
  try {
    if (!(await renderToolsAvailable())) {
      // Ohne Werkzeuge: als „failed“ markieren (Anzeige „Live-Tempo“); der nächste Start versucht es erneut
      const ids = queue.splice(0)
      for (const id of ids) {
        await setStatus(id, { renderStatus: 'failed', renderError: 'ffmpeg/rubberband nicht verfügbar' }).catch(() => {})
      }
      return
    }
    while (queue.length) {
      const id = queue.shift()!
      await renderVariant(id).catch(error => console.error('[CHAPEL] Render-Fehler:', error))
    }
  } finally {
    working = false
  }
}

/** Reiht eine Variante zum Vorberechnen ein (nacheinander, um die CPU nicht zu überlasten) */
export function queueVariantRender(id: number) {
  if (!queue.includes(id)) queue.push(id)
  void work()
}

/** Beim Start: alle Varianten ohne passende gerenderte Datei (neu) vorberechnen */
export async function backfillVariantRenders() {
  const db = useDb()
  const variants = await db.select().from(schema.tracks).where(isNotNull(schema.tracks.parentTrackId))
  const todo = variants.filter(t => !isRendered(t))
  if (!todo.length) return
  // Abgebrochene Läufe zurücksetzen
  await db.update(schema.tracks)
    .set({ renderStatus: 'pending' })
    .where(and(isNotNull(schema.tracks.parentTrackId), eq(schema.tracks.renderStatus, 'rendering')))
  if (await renderToolsAvailable()) console.info(`[CHAPEL] ${todo.length} Tempo-Variante(n) werden vorberechnet …`)
  for (const t of todo) queueVariantRender(t.id)
}
