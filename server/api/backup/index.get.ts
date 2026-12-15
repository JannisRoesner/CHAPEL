import { parseBackupParts } from '#shared/constants/backup'

/** Sicherung als ZIP (`?parts=library,templates,services,users,branding`, leer = alles). */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const parts = parseBackupParts(getQuery(event).parts)
  const zip = await createBackupZip(parts)

  setHeader(event, 'Content-Type', 'application/zip')
  setHeader(event, 'Content-Length', zip.size)
  setHeader(event, 'Cache-Control', 'no-store')
  setHeader(event, 'Content-Disposition', `attachment; filename="${backupFilename(parts)}"`)
  return sendStream(event, zip.stream)
})
