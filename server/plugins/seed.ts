export default defineNitroPlugin(async () => {
  await ensureAudioStorage()
  await ensureBrandingStorage()
  await seedAdminIfNeeded()
  await seedDefaultServiceTypeIfNeeded()
  // Tempo-Varianten im Hintergrund vorberechnen (blockiert den Start nicht)
  void backfillVariantRenders().catch(error => console.error('[CHAPEL] Backfill der Tempo-Varianten fehlgeschlagen:', error))
})
