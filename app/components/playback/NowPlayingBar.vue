<script setup lang="ts">
import { computed } from 'vue'

import type { PlaylistStepDto } from '#shared/types/chapel'
import type { PlayerState } from '~/composables/useChapelPlayer'

const props = defineProps<{
  step: PlaylistStepDto | null
  state: PlayerState
  progress: number
  currentTime: number
  duration: number
  looping?: boolean
  fading?: boolean
}>()

defineEmits<{
  togglePlay: []
  stop: []
  next: []
  toggleLoop: []
  fadeOut: []
}>()

const showExtras = computed(() => Boolean(props.step?.trackId && (props.step.allowLoop || props.step.allowFade)))

const totalDurationMs = computed(() => {
  if (props.duration > 0 && Number.isFinite(props.duration)) {
    return props.duration * 1000
  }
  return props.step?.durationMs ?? 0
})

const elapsedMs = computed(() => {
  if (props.state === 'pausedAfterTrack') {
    return totalDurationMs.value
  }
  if (props.state === 'playing' || props.state === 'paused') {
    return props.currentTime * 1000
  }
  return 0
})

const showProgress = computed(() => Boolean(props.step?.trackId))
</script>

<template>
  <div class="rounded-2xl border border-default bg-elevated/50 p-6 space-y-4">
    <div class="text-center min-h-16 min-w-0">
      <p class="text-sm text-muted">
        {{ step?.label || '—' }}
      </p>
      <h2 class="text-2xl md:text-3xl font-semibold mt-1 truncate">
        {{ step?.title || 'Kein Track' }}
      </h2>
      <p
        v-if="step?.composer || step?.verses"
        class="text-muted mt-1 truncate"
      >
        {{ [step?.composer, step?.verses ? versesLabel(step.verses) : null].filter(Boolean).join(' · ') }}
      </p>
    </div>

    <UProgress
      v-if="showProgress"
      :model-value="progress"
      :max="100"
    />

    <p
      v-if="showProgress"
      class="text-center text-sm text-muted"
    >
      {{ formatDuration(elapsedMs) }} / {{ formatDuration(totalDurationMs) }}
    </p>

    <div class="flex flex-wrap items-center justify-center gap-3 sm:gap-4">
      <UButton
        size="xl"
        color="primary"
        class="min-w-0 flex-1 sm:min-w-32 min-h-16 text-lg"
        :disabled="!step?.trackId"
        @click="$emit('togglePlay')"
      >
        <FontAwesomeIcon
          :icon="state === 'playing' ? 'pause' : 'play'"
          class="text-2xl"
        />
      </UButton>

      <UButton
        size="xl"
        variant="outline"
        class="min-w-0 flex-1 sm:min-w-32 min-h-16 text-lg"
        @click="$emit('next')"
      >
        <FontAwesomeIcon
          icon="forward-step"
          class="mr-2"
        />
        Nächster
      </UButton>
    </div>

    <div
      v-if="showExtras"
      class="flex flex-wrap items-center justify-center gap-3"
    >
      <UButton
        v-if="step?.allowLoop"
        size="lg"
        :variant="looping ? 'solid' : 'outline'"
        color="neutral"
        icon="i-lucide-repeat"
        class="press min-h-14 min-w-0 flex-1 justify-center sm:flex-none sm:min-w-40"
        :aria-pressed="looping"
        :disabled="fading"
        @click="$emit('toggleLoop')"
      >
        {{ looping ? 'Wiederholung an' : 'Wiederholen' }}
      </UButton>
      <UButton
        v-if="step?.allowFade"
        size="lg"
        variant="outline"
        color="neutral"
        :icon="fading ? 'i-lucide-loader-2' : 'i-lucide-volume-1'"
        class="press min-h-14 min-w-0 flex-1 justify-center sm:flex-none sm:min-w-40"
        :ui="{ leadingIcon: fading ? 'animate-spin' : '' }"
        :disabled="state !== 'playing' || fading"
        @click="$emit('fadeOut')"
      >
        {{ fading ? 'Blendet aus…' : 'Ausblenden' }}
      </UButton>
    </div>

    <p
      v-if="state === 'pausedAfterTrack'"
      class="text-center text-sm text-primary"
    >
      Letzter Titel beendet
    </p>
  </div>
</template>

<style scoped>
:deep(button) {
  touch-action: manipulation;
}
</style>
