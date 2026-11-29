import { eq } from 'drizzle-orm'

import { useDb, schema } from '../../database'

export default defineEventHandler(async (event) => {
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isFinite(id)) {
    throw createError({ statusCode: 400, statusMessage: 'Ungültige ID' })
  }

  const db = useDb()
  const [existing] = await db
    .select()
    .from(schema.tracks)
    .where(eq(schema.tracks.id, id))
    .limit(1)

  if (!existing) {
    throw createError({ statusCode: 404, statusMessage: 'Track nicht gefunden' })
  }

  // Beim Löschen eines Originals fallen seine Varianten per Kaskade mit weg
  const variants = existing.parentTrackId
    ? []
    : await db.select().from(schema.tracks).where(eq(schema.tracks.parentTrackId, id))

  await db.delete(schema.tracks).where(eq(schema.tracks.id, id))

  // Dateien nur entfernen, wenn kein anderer Track sie nutzt
  // (nicht gerenderte Varianten teilen die Datei des Originals)
  await removeAudioFileIfUnused(existing.storageKey)
  await removeAudioFileIfUnused(existing.renderedStorageKey)
  for (const variant of variants) await removeAudioFileIfUnused(variant.renderedStorageKey)

  broadcastEvent({ type: 'track.deleted', payload: { id } })
  return { ok: true }
})
