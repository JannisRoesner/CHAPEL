<script setup lang="ts">
import type { TrackCategory, TrackDto } from '#shared/types/chapel'

const categoryOptions = computed(() => useElementTypesStore().options)

const props = defineProps<{
  track: TrackDto | null
  open: boolean
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  'saved': [track: TrackDto]
}>()

const title = ref('')
const composer = ref('')
/** Anzahl aufgenommener Strophen; leer = unbekannt */
const verses = ref<number | null>(null)
const category = ref<TrackCategory>(SONG_KIND)
const saving = ref(false)

watch(
  () => props.track,
  (track) => {
    if (track) {
      title.value = track.title
      composer.value = track.composer || ''
      verses.value = track.verses
      category.value = track.category
    }
  },
  { immediate: true }
)

async function save() {
  if (!props.track) return
  saving.value = true
  try {
    const updated = await $fetch<TrackDto>(`/api/tracks/${props.track.id}`, {
      method: 'PATCH',
      body: {
        title: title.value.trim(),
        composer: composer.value.trim() || null,
        verses: verses.value || null,
        category: category.value
      }
    })
    emit('saved', updated)
    emit('update:open', false)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal
    :open="open"
    @update:open="emit('update:open', $event)"
  >
    <template #content>
      <UCard>
        <template #header>
          <h3 class="text-lg font-semibold">
            Track bearbeiten
          </h3>
        </template>

        <div class="space-y-4">
          <UFormField label="Titel">
            <UInput
              v-model="title"
              class="w-full"
              required
            />
          </UFormField>
          <UFormField label="Komponist">
            <UInput
              v-model="composer"
              class="w-full"
            />
          </UFormField>
          <UFormField
            label="Aufgenommene Strophen"
            help="Wird in Vorlagen, Gottesdiensten und der Wiedergabe angezeigt. Leer lassen, wenn unbekannt."
          >
            <UInputNumber
              v-model="verses"
              :min="1"
              :max="99"
              placeholder="z. B. 3"
              class="w-full sm:w-40"
            />
          </UFormField>
          <UFormField label="Kategorie">
            <USelect
              v-model="category"
              class="w-full"
              :items="categoryOptions"
            />
          </UFormField>
        </div>

        <template #footer>
          <div class="flex flex-col-reverse sm:flex-row gap-2 sm:justify-end">
            <UButton
              variant="ghost"
              color="neutral"
              class="min-h-11 justify-center"
              @click="emit('update:open', false)"
            >
              Abbrechen
            </UButton>
            <UButton
              class="min-h-11 justify-center"
              :loading="saving"
              @click="save"
            >
              Speichern
            </UButton>
          </div>
        </template>
      </UCard>
    </template>
  </UModal>
</template>
