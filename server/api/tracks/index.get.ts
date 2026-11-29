import { and, asc, desc, eq, ilike, or } from 'drizzle-orm'

import { useDb, schema } from '../../database'

export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const search = typeof query.search === 'string' ? query.search.trim() : ''
  const category = typeof query.category === 'string' ? query.category : undefined

  const db = useDb()
  const conditions = []

  if (search) {
    conditions.push(
      or(
        ilike(schema.tracks.title, `%${search}%`),
        ilike(schema.tracks.composer, `%${search}%`),
        ilike(schema.tracks.originalFilename, `%${search}%`)
      )
    )
  }

  if (category && category !== 'all') {
    conditions.push(eq(schema.tracks.category, category))
  }

  const rows = await db
    .select()
    .from(schema.tracks)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(schema.tracks.updatedAt), asc(schema.tracks.playbackRate))

  return rows.map(toTrackDto)
})
