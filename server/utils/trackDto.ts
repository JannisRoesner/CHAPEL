import type { schema } from '../database'
import type { TrackDto } from '#shared/types/chapel'

export function toTrackDto(track: typeof schema.tracks.$inferSelect): TrackDto {
  const playback = trackPlayback(track)
  return {
    id: track.id,
    title: track.title,
    composer: track.composer,
    verses: track.verses,
    durationMs: playback.durationMs,
    category: track.category,
    categoryId: track.categoryId,
    fileHash: track.fileHash,
    originalFilename: track.originalFilename,
    mimeType: track.mimeType,
    fileSizeBytes: track.fileSizeBytes,
    parentTrackId: track.parentTrackId,
    playbackRate: track.playbackRate,
    renderStatus: track.parentTrackId ? track.renderStatus ?? 'pending' : null,
    streamUrl: playback.streamUrl,
    streamRate: playback.rate,
    createdAt: track.createdAt.toISOString(),
    updatedAt: track.updatedAt.toISOString()
  }
}
