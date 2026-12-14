export default defineNitroPlugin(async () => {
  await ensureAudioStorage()
  await ensureBrandingStorage()
  await seedAdminIfNeeded()
  await seedDefaultServiceTypeIfNeeded()
  // Aufnahmen im Hintergrund aufbereiten: Lautheit angleichen, Tempo-Varianten strecken (blockiert den Start nicht)
  void backfillTrackRenders().catch(error => console.error('[CHAPEL] Aufbereitung beim Start fehlgeschlagen:', error))
})
