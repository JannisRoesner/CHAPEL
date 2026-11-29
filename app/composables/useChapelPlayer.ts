import type { PlaylistStepDto } from '#shared/types/chapel'

export type PlayerState = 'idle' | 'playing' | 'paused' | 'pausedAfterTrack'

/** Dauer des Ausblendens in Sekunden */
export const FADE_OUT_SECONDS = 8

/** Nicht-destruktive Tempo-Anpassung, tonhöhenerhaltend */
export function applyRate(audio: HTMLAudioElement, rate: number) {
  audio.preservesPitch = true
  audio.defaultPlaybackRate = rate
  audio.playbackRate = rate
}

export function useChapelPlayer() {
  const audio = import.meta.client ? new Audio() : null
  const playlist = ref<PlaylistStepDto[]>([])
  const currentIndex = ref(0)
  const state = ref<PlayerState>('idle')
  const progress = ref(0)
  const currentTime = ref(0)
  const duration = ref(0)
  const loadedTrackId = ref<number | null>(null)
  const lastFinishedIndex = ref<number | null>(null)
  /** Stück läuft in Schleife, bis abgeschaltet oder ausgeblendet */
  const looping = ref(false)
  /** Ausblenden läuft gerade */
  const fading = ref(false)

  const currentStep = computed(() => playlist.value[currentIndex.value] ?? null)

  // Lautstärke über Web Audio: iOS erlaubt kein Setzen von audio.volume.
  // Wird erst beim ersten Stück mit „Ausblenden“ angelegt (Nutzergeste nötig).
  let audioCtx: AudioContext | null = null
  let gain: GainNode | null = null
  let fadeTimer: ReturnType<typeof setTimeout> | undefined
  let volumeTimer: ReturnType<typeof setInterval> | undefined

  function ensureGain(): GainNode | null {
    if (gain || !audio) return gain
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctx) return null
    try {
      audioCtx = new Ctx()
      const source = audioCtx.createMediaElementSource(audio)
      gain = audioCtx.createGain()
      source.connect(gain).connect(audioCtx.destination)
    } catch {
      gain = null
    }
    return gain
  }

  function resumeAudioContext() {
    if (audioCtx?.state === 'suspended') void audioCtx.resume()
  }

  function restoreVolume() {
    clearTimeout(fadeTimer)
    clearInterval(volumeTimer)
    fading.value = false
    if (gain && audioCtx) {
      gain.gain.cancelScheduledValues(audioCtx.currentTime)
      gain.gain.setValueAtTime(1, audioCtx.currentTime)
    }
    if (audio) audio.volume = 1
  }

  function onTrackFinished() {
    restoreVolume()
    lastFinishedIndex.value = currentIndex.value
    progress.value = 100

    if (currentIndex.value < playlist.value.length - 1) {
      resetPlayback()
      currentIndex.value++
    } else {
      state.value = 'pausedAfterTrack'
    }
  }

  if (import.meta.client && audio) {
    audio.addEventListener('timeupdate', () => {
      currentTime.value = audio.currentTime
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        duration.value = audio.duration
      }
      progress.value = duration.value ? (audio.currentTime / duration.value) * 100 : 0
    })

    audio.addEventListener('loadedmetadata', () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        duration.value = audio.duration
      }
    })

    audio.addEventListener('ended', onTrackFinished)
  }

  onUnmounted(() => {
    restoreVolume()
    audio?.pause()
    void audioCtx?.close()
  })

  async function loadPlaylist(steps: PlaylistStepDto[], startIndex = 0) {
    resetPlayback()
    lastFinishedIndex.value = null
    playlist.value = steps
    const last = Math.max(0, steps.length - 1)
    currentIndex.value = Math.min(Math.max(0, startIndex), last)
  }

  async function playCurrent() {
    const step = currentStep.value
    if (!step?.trackId || !audio) return

    restoreVolume()
    if (step.allowFade) ensureGain()
    resumeAudioContext()
    audio.loop = looping.value

    if (state.value === 'paused' && loadedTrackId.value === step.trackId && !audio.ended) {
      await audio.play()
      state.value = 'playing'
      return
    }

    if (!step.streamUrl) return

    if (loadedTrackId.value !== step.trackId || audio.ended) {
      audio.src = step.streamUrl
      loadedTrackId.value = step.trackId
      if (audio.ended) {
        audio.currentTime = 0
      }
    }

    applyRate(audio, step.playbackRate ?? 1)
    await audio.play()
    state.value = 'playing'
  }

  function pause() {
    if (!audio) return
    restoreVolume()
    audio.pause()
    state.value = 'paused'
  }

  function resetPlayback() {
    if (!audio) return
    restoreVolume()
    looping.value = false
    audio.loop = false
    audio.pause()
    audio.currentTime = 0
    progress.value = 0
    currentTime.value = 0
    duration.value = 0
    loadedTrackId.value = null
    state.value = 'idle'
  }

  function togglePlay() {
    if (state.value === 'playing') {
      pause()
      return
    }
    playCurrent()
  }

  /** Wiederholung an/aus – das Stück beginnt am Ende von vorn */
  function toggleLoop() {
    looping.value = !looping.value
    if (audio) audio.loop = looping.value
  }

  /** Blendet das laufende Stück aus und beendet es danach wie regulär */
  function fadeOut(seconds = FADE_OUT_SECONDS) {
    if (!audio || state.value !== 'playing' || fading.value) return
    fading.value = true
    // Schleife läuft während des Ausblendens weiter (sonst endet ein kurzes Stück abrupt),
    // wird aber nicht mehr als „an“ angezeigt
    looping.value = false

    const node = ensureGain()
    if (node && audioCtx) {
      resumeAudioContext()
      const now = audioCtx.currentTime
      node.gain.cancelScheduledValues(now)
      node.gain.setValueAtTime(node.gain.value, now)
      node.gain.linearRampToValueAtTime(0.0001, now + seconds)
    } else {
      // Ohne Web Audio: Lautstärke schrittweise senken (wirkt nicht auf iOS)
      const steps = seconds * 20
      let i = 0
      volumeTimer = setInterval(() => {
        i++
        audio.volume = Math.max(0, 1 - i / steps)
        if (i >= steps) clearInterval(volumeTimer)
      }, 50)
    }

    fadeTimer = setTimeout(() => {
      audio.loop = false
      audio.pause()
      onTrackFinished()
    }, seconds * 1000)
  }

  function playNext() {
    if (currentIndex.value < playlist.value.length - 1) {
      resetPlayback()
      currentIndex.value++
      playCurrent()
    }
  }

  function selectStep(index: number) {
    if (index < 0 || index >= playlist.value.length) return
    resetPlayback()
    currentIndex.value = index
  }

  return {
    playlist,
    currentIndex,
    state,
    progress,
    currentTime,
    duration,
    currentStep,
    lastFinishedIndex,
    looping,
    fading,
    loadPlaylist,
    togglePlay,
    toggleLoop,
    fadeOut,
    stop: resetPlayback,
    playNext,
    playCurrent,
    selectStep
  }
}
