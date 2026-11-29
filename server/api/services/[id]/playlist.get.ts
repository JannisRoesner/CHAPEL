import { asc, eq } from 'drizzle-orm'

import { useDb, schema } from '../../../database'
import type { PlaylistStepDto } from '#shared/types/chapel'

export default defineEventHandler(async (event) => {
  const serviceId = Number(getRouterParam(event, 'id'))
  if (!Number.isFinite(serviceId)) {
    throw createError({ statusCode: 400, statusMessage: 'Ungültige ID' })
  }

  const db = useDb()
  const rows = await db
    .select({ item: schema.serviceItems, track: schema.tracks })
    .from(schema.serviceItems)
    .leftJoin(schema.tracks, eq(schema.serviceItems.trackId, schema.tracks.id))
    .where(eq(schema.serviceItems.serviceId, serviceId))
    .orderBy(asc(schema.serviceItems.position))

  const types = await elementTypeMap(db)
  const steps: PlaylistStepDto[] = rows.map(({ item, track }) => {
    const playback = track ? trackPlayback(track) : null
    return {
      id: item.id,
      position: item.position,
      kind: item.kind,
      label: item.label,
      trackId: item.trackId,
      title: track?.title ?? null,
      composer: track?.composer ?? null,
      durationMs: playback?.durationMs ?? null,
      playbackRate: playback?.rate ?? 1,
      tempo: track?.playbackRate ?? null,
      streamUrl: playback?.streamUrl ?? null,
      verses: track?.verses ?? null,
      allowFade: item.allowFade && !types.get(item.kind)?.fixed,
      allowLoop: item.allowLoop && !types.get(item.kind)?.fixed
    }
  })

  return steps
})
