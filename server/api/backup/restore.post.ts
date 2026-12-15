let restoring = false

/**
 * Stellt eine Komplettsicherung wieder her (ZIP als Request-Body, `Content-Type: application/zip`).
 * Ersetzt die in der Sicherung enthaltenen Bereiche; enthält sie Benutzerkonten, ist danach eine neue Anmeldung nötig.
 */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  if (restoring) {
    throw createError({ statusCode: 409, statusMessage: 'Es läuft bereits eine Wiederherstellung' })
  }

  restoring = true
  try {
    const summary = await restoreBackup(event.node.req)
    if (summary.relogin) await clearUserSession(event)
    broadcastElementTypes()
    return summary
  } catch (error) {
    if ((error as { statusCode?: number }).statusCode) throw error
    console.error('[CHAPEL] Wiederherstellung fehlgeschlagen:', error)
    const message = (error as Error).message || 'Wiederherstellung fehlgeschlagen'
    throw createError({ statusCode: 400, statusMessage: message, message })
  } finally {
    restoring = false
  }
})
