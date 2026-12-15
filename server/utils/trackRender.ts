import { spawn } from 'node:child_process'
import { createReadStream, existsSync } from 'node:fs'
import { copyFile, mkdtemp, rm, stat, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

import { eq, or } from 'drizzle-orm'

import { schema, useDb } from '../database'

/**
 * Server-seitige Aufbereitung jeder Aufnahme – einmal rechnen, überall gleich gut abspielen.
 *
 * Jeder Track (Original wie Tempo-Variante) bekommt eine eigene, abspielfertige MP3:
 *   - Tempo-Varianten: ffmpeg (dekodieren → WAV) → Rubber Band R3 „finer“ (`rubberband -3 --tempo X`)
 *   - Lautheits-Angleichung (alle): ffmpeg `loudnorm` nach EBU R128, zwei Durchgänge
 *     (messen, dann linear angleichen) auf {@link LOUDNESS}
 *   - Kodierung: LAME VBR V0
 * Die hochgeladene Original-Datei bleibt unverändert erhalten. Bis die Datei fertig ist – oder
 * falls das Rendern fehlschlägt bzw. die Werkzeuge fehlen – gilt das bisherige Verhalten:
 * Original-Datei + playbackRate.
 */

type TrackRow = typeof schema.tracks.$inferSelect

const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg'
const FFPROBE = process.env.FFPROBE_PATH || 'ffprobe'
const RUBBERBAND = process.env.RUBBERBAND_PATH || 'rubberband'
const RENDERED_MIME = 'audio/mpeg'
const RENDERED_EXT = 'mp3'

/** Ziel der Lautheits-Angleichung: integrierte Lautheit, True Peak, Lautheitsumfang */
export const LOUDNESS = { I: -16, TP: -1.5, LRA: 11 } as const

/**
 * Kennung der Aufbereitung. Ändert sie sich (anderes Ziel, andere Kette), werden beim
 * nächsten Start alle Tracks neu gerechnet.
 */
export const RENDER_PROFILE = `v1;rubberband-r3;loudnorm:I=${LOUDNESS.I}:TP=${LOUDNESS.TP}:LRA=${LOUDNESS.LRA};lame-v0`

/** Der Track hat eine aufbereitete (und vorhandene) Datei für sein aktuelles Tempo und Profil */
export function isRendered(track: TrackRow): boolean {
  return track.renderStatus === 'ready'
    && track.renderedProfile === RENDER_PROFILE
    && !!track.renderedStorageKey
    && !!track.renderedFileHash
    && track.renderedSizeBytes != null
    && track.renderedRate != null
    && Math.abs(track.renderedRate - track.playbackRate) < 0.001
    && existsSync(getAudioFilePath(track.renderedStorageKey))
}

/** Abspielquelle eines Tracks: aufbereitete Datei (Tempo 1) oder Original + Tempo */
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

function run(cmd: string, args: string[]): Promise<{ stdout: string, stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d: Buffer) => (stdout += d.toString()))
    child.stderr.on('data', (d: Buffer) => (stderr = (stderr + d.toString()).slice(-20000)))
    child.on('error', reject)
    child.on('close', code => code === 0
      ? resolve({ stdout, stderr })
      : reject(new Error(`${cmd} exit ${code}: ${stderr.trim().split('\n').slice(-3).join(' | ')}`)))
  })
}

function checkTool(cmd: string, args: string[]): Promise<boolean> {
  return run(cmd, args).then(() => true, (error) => {
    console.warn(`[CHAPEL] ${cmd} nicht verfügbar: ${(error as Error).message}`)
    return false
  })
}

let ffmpegCheck: Promise<boolean> | null = null
let rubberbandCheck: Promise<boolean> | null = null

/** ffmpeg + ffprobe: nötig für jede Aufbereitung */
function ffmpegAvailable() {
  ffmpegCheck ??= Promise.all([checkTool(FFMPEG, ['-version']), checkTool(FFPROBE, ['-version'])]).then(r => r.every(Boolean))
  return ffmpegCheck
}

/** rubberband: zusätzlich nötig für Tempo-Varianten */
function rubberbandAvailable() {
  rubberbandCheck ??= checkTool(RUBBERBAND, ['--version'])
  return rubberbandCheck
}

async function fileSha256(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

async function probeNumber(path: string, entry: string): Promise<number | null> {
  try {
    const { stdout } = await run(FFPROBE, ['-v', 'error', '-select_streams', 'a:0', '-show_entries', entry, '-of', 'csv=p=0', path])
    const value = Number.parseFloat(stdout.trim().split(/\s+/)[0] ?? '')
    return Number.isFinite(value) ? value : null
  } catch {
    return null
  }
}

async function probeDurationMs(path: string): Promise<number | null> {
  const seconds = await probeNumber(path, 'format=duration')
  return seconds != null ? Math.round(seconds * 1000) : null
}

interface LoudnessMeasurement {
  input_i: string
  input_tp: string
  input_lra: string
  input_thresh: string
  target_offset: string
}

/** Erster loudnorm-Durchgang: misst die Aufnahme. `null` bei Stille/unmessbar. */
async function measureLoudness(source: string): Promise<LoudnessMeasurement | null> {
  const filter = `loudnorm=I=${LOUDNESS.I}:TP=${LOUDNESS.TP}:LRA=${LOUDNESS.LRA}:print_format=json`
  const { stderr } = await run(FFMPEG, ['-hide_banner', '-nostats', '-i', source, '-vn', '-af', filter, '-f', 'null', '-'])
  const json = stderr.slice(stderr.lastIndexOf('{'), stderr.lastIndexOf('}') + 1)
  try {
    const m = JSON.parse(json) as LoudnessMeasurement
    const values = [m.input_i, m.input_tp, m.input_lra, m.input_thresh, m.target_offset].map(Number)
    return values.every(Number.isFinite) ? m : null
  } catch {
    return null
  }
}

/** Löscht eine Audiodatei, sofern kein Track (Original oder aufbereitete Datei) sie noch nutzt */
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

function describe(track: TrackRow) {
  return track.parentTrackId
    ? `Tempo-Variante ${track.id} (${Math.round(track.playbackRate * 100)} %)`
    : `Track ${track.id}`
}

async function renderTrack(id: number) {
  const db = useDb()
  const [track] = await db.select().from(schema.tracks).where(eq(schema.tracks.id, id)).limit(1)
  if (!track || isRendered(track)) return
  const [source] = track.parentTrackId
    ? await db.select().from(schema.tracks).where(eq(schema.tracks.id, track.parentTrackId)).limit(1)
    : [track]
  if (!source) return

  const rate = track.playbackRate
  const stretch = Math.abs(rate - 1) >= 0.001
  if (stretch && !(await rubberbandAvailable())) {
    await setStatus(id, { renderStatus: 'failed', renderError: 'rubberband nicht verfügbar' })
    return
  }
  await setStatus(id, { renderStatus: 'rendering', renderError: null })

  const dir = await mkdtemp(join(tmpdir(), 'chapel-render-'))
  try {
    const original = getAudioFilePath(source.storageKey)
    const sampleRate = Math.min(48000, (await probeNumber(original, 'stream=sample_rate')) ?? 44100)

    // 1. Tempo (nur Varianten)
    let input = original
    if (stretch) {
      const decoded = join(dir, 'in.wav')
      const stretched = join(dir, 'stretched.wav')
      await run(FFMPEG, ['-v', 'error', '-y', '-i', original, '-vn', '-c:a', 'pcm_f32le', decoded])
      await run(RUBBERBAND, ['-3', '-q', '--tempo', String(rate), decoded, stretched])
      input = stretched
    }

    // 2. Lautheit messen und linear angleichen, 3. als MP3 kodieren
    const m = await measureLoudness(input)
    const filter = m
      ? `loudnorm=I=${LOUDNESS.I}:TP=${LOUDNESS.TP}:LRA=${LOUDNESS.LRA}`
      + `:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}`
      + `:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true:print_format=none`
      : 'anull'
    const encoded = join(dir, `out.${RENDERED_EXT}`)
    await run(FFMPEG, ['-v', 'error', '-y', '-i', input, '-vn', '-af', filter, '-ar', String(sampleRate), '-c:a', 'libmp3lame', '-q:a', '0', encoded])

    const hash = await fileSha256(encoded)
    const storageKey = `${hash}.${RENDERED_EXT}`
    const target = getAudioFilePath(storageKey)
    await copyFile(encoded, target)
    const { size } = await stat(target)
    const durationMs = await probeDurationMs(target)

    // Tempo zwischenzeitlich geändert oder Track gelöscht? Dann verwerfen (und ggf. neu einreihen)
    const [current] = await db.select().from(schema.tracks).where(eq(schema.tracks.id, id)).limit(1)
    if (!current) {
      await removeAudioFileIfUnused(storageKey)
      return
    }
    if (Math.abs(current.playbackRate - rate) >= 0.001) {
      await removeAudioFileIfUnused(storageKey)
      queueTrackRender(id)
      return
    }

    const previousKey = current.renderedStorageKey
    await setStatus(id, {
      renderStatus: 'ready',
      renderError: null,
      renderedRate: rate,
      renderedProfile: RENDER_PROFILE,
      renderedStorageKey: storageKey,
      renderedFileHash: hash,
      renderedMimeType: RENDERED_MIME,
      renderedSizeBytes: size,
      renderedDurationMs: durationMs ?? (source.durationMs ? Math.round(source.durationMs / rate) : null),
      updatedAt: new Date()
    })
    if (previousKey && previousKey !== storageKey) await removeAudioFileIfUnused(previousKey)
    const gain = m ? ` (Lautheit ${Number(m.input_i).toFixed(1)} → ${LOUDNESS.I} LUFS)` : ' (nicht messbar, unverändert)'
    console.info(`[CHAPEL] ${describe(current)} aufbereitet${gain}`)
  } catch (error) {
    console.error(`[CHAPEL] ${describe(track)} konnte nicht aufbereitet werden:`, error)
    await setStatus(id, { renderStatus: 'failed', renderError: (error as Error).message.slice(0, 500) })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

const queue: number[] = []
let working = false
let paused = false

/** Hält die Aufbereitung an (z. B. während einer Wiederherstellung) und wartet auf den laufenden Track. */
export async function pauseTrackRenders() {
  paused = true
  queue.splice(0)
  while (working) await new Promise(resolve => setTimeout(resolve, 250))
}

export function resumeTrackRenders() {
  paused = false
}

async function work() {
  if (working) return
  working = true
  try {
    if (!(await ffmpegAvailable())) {
      // Ohne Werkzeuge: als „failed“ markieren (Original wird abgespielt); der nächste Start versucht es erneut
      const ids = queue.splice(0)
      for (const id of ids) {
        await setStatus(id, { renderStatus: 'failed', renderError: 'ffmpeg nicht verfügbar' }).catch(() => {})
      }
      return
    }
    while (queue.length && !paused) {
      const id = queue.shift()!
      await renderTrack(id).catch(error => console.error('[CHAPEL] Render-Fehler:', error))
    }
  } finally {
    working = false
  }
}

/** Reiht einen Track zum Aufbereiten ein (nacheinander, um die CPU nicht zu überlasten) */
export function queueTrackRender(id: number) {
  if (paused) return
  if (!queue.includes(id)) queue.push(id)
  void work()
}

/** Beim Start: alle Tracks ohne passende aufbereitete Datei (neu) rechnen, Originale zuerst */
export async function backfillTrackRenders() {
  const db = useDb()
  const tracks = await db.select().from(schema.tracks)
  const todo = tracks
    .filter(t => !isRendered(t))
    .sort((a, b) => Number(a.parentTrackId != null) - Number(b.parentTrackId != null) || a.id - b.id)
  if (!todo.length) return
  // Abgebrochene oder veraltete Läufe als ausstehend markieren
  for (const t of todo) {
    if (t.renderStatus !== 'pending') await db.update(schema.tracks).set({ renderStatus: 'pending' }).where(eq(schema.tracks.id, t.id))
  }
  if (await ffmpegAvailable()) console.info(`[CHAPEL] ${todo.length} Track(s) werden aufbereitet …`)
  for (const t of todo) queueTrackRender(t.id)
}
