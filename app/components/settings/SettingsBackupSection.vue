<script setup lang="ts">
import { BACKUP_PART_INFO, BACKUP_PARTS, type BackupPart } from '#shared/constants/backup'

interface RestoreSummary {
  parts: BackupPart[]
  relogin: boolean
  elementTypes: number
  tracks: number
  serviceTypes: number
  services: number
  users: number
  audioFiles: number
}

interface BackupInfo {
  parts: BackupPart[]
  counts: Record<string, number>
  exportedAt: string
}

const toast = useToast()
const localSession = useLocalSession()

// --- Herunterladen ---------------------------------------------------------

const exportOpen = ref(false)
const selected = ref<BackupPart[]>([...BACKUP_PARTS])

function toggle(part: BackupPart, value: boolean | 'indeterminate') {
  selected.value = value === true
    ? BACKUP_PARTS.filter(p => p === part || selected.value.includes(p))
    : selected.value.filter(p => p !== part)
}

const exportHref = computed(() =>
  selected.value.length === BACKUP_PARTS.length ? '/api/backup' : `/api/backup?parts=${selected.value.join(',')}`
)

function startDownload() {
  const link = document.createElement('a')
  link.href = exportHref.value
  link.download = ''
  document.body.appendChild(link)
  link.click()
  link.remove()
  exportOpen.value = false
}

// --- Wiederherstellen ------------------------------------------------------

const fileInput = ref<HTMLInputElement | null>(null)
const pendingFile = ref<File | null>(null)
const pendingInfo = ref<BackupInfo | null>(null)
const confirmOpen = ref(false)
const restoring = ref(false)
const progress = ref(0)

function formatSize(bytes: number) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1).replace('.', ',')} GB`
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1).replace('.', ',')} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

function formatDate(iso: string) {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })
}

/** Liest `backup.json` (erster, unkomprimierter Eintrag) direkt aus der ZIP-Datei. */
async function readBackupInfo(file: File): Promise<BackupInfo | null> {
  try {
    const head = new DataView(await file.slice(0, 30).arrayBuffer())
    if (head.byteLength < 30 || head.getUint32(0, true) !== 0x04034B50 || head.getUint16(8, true) !== 0) return null
    const size = head.getUint32(18, true)
    const nameLength = head.getUint16(26, true)
    const extraLength = head.getUint16(28, true)
    if (await file.slice(30, 30 + nameLength).text() !== 'backup.json') return null
    const start = 30 + nameLength + extraLength
    const data = JSON.parse(await file.slice(start, start + size).text())
    if (data?.format !== 'chapel.backup') return null
    const parts = Array.isArray(data.parts) ? BACKUP_PARTS.filter(p => data.parts.includes(p)) : [...BACKUP_PARTS]
    return { parts, counts: data.counts ?? {}, exportedAt: data.exportedAt ?? '' }
  } catch {
    return null
  }
}

function partCount(part: BackupPart, counts: Record<string, number>) {
  switch (part) {
    case 'library': return `${counts.tracks ?? 0} Aufnahmen`
    case 'templates': return `${counts.serviceTypes ?? 0} Vorlagen`
    case 'services': return `${counts.services ?? 0} Gottesdienste`
    case 'users': return `${counts.users ?? 0} Konten`
    default: return ''
  }
}

async function onFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  const info = await readBackupInfo(file)
  if (!info) {
    toast.add({
      title: 'Keine CHAPEL-Sicherung',
      description: 'Bitte die unveränderte ZIP-Datei verwenden, die CHAPEL unter „Sicherung herunterladen“ erzeugt hat.',
      color: 'error'
    })
    return
  }
  pendingFile.value = file
  pendingInfo.value = info
  confirmOpen.value = true
}

/** Upload per XHR, um den Fortschritt anzeigen zu können */
function upload(file: File): Promise<RestoreSummary> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/api/backup/restore')
    xhr.setRequestHeader('Content-Type', 'application/zip')
    xhr.responseType = 'json'
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) progress.value = Math.round((e.loaded / e.total) * 100)
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.response as RestoreSummary)
      else {
        const body = xhr.response as { message?: string, statusMessage?: string } | null
        const fallback = xhr.status === 413 ? 'Die Datei ist zu groß für den Server (Upload-Limit des Proxys).' : `Fehler ${xhr.status}`
        reject(new Error(body?.message || body?.statusMessage || fallback))
      }
    }
    xhr.onerror = () => reject(new Error('Verbindung unterbrochen'))
    xhr.send(file)
  })
}

async function restore() {
  const file = pendingFile.value
  if (!file) return
  restoring.value = true
  progress.value = 0
  try {
    const result = await upload(file)
    confirmOpen.value = false
    const restored = result.parts.map(p => BACKUP_PART_INFO[p].label).join(', ')
    toast.add({
      title: 'Sicherung wiederhergestellt',
      description: result.relogin ? `${restored}. Bitte neu anmelden.` : `${restored}.`,
      color: 'success'
    })
    setTimeout(() => {
      if (result.relogin) {
        localSession.clearLocalSession()
        window.location.href = '/?login=1'
      } else {
        window.location.reload()
      }
    }, 1500)
  } catch (e) {
    toast.add({ title: 'Wiederherstellung fehlgeschlagen', description: (e as Error).message, color: 'error', duration: 12000 })
  } finally {
    restoring.value = false
  }
}

watch(confirmOpen, (open) => {
  if (!open && !restoring.value) {
    pendingFile.value = null
    pendingInfo.value = null
  }
})
</script>

<template>
  <div class="space-y-6">
    <div class="space-y-3">
      <p class="font-semibold">
        Sicherung herunterladen
      </p>
      <p class="text-sm text-muted">
        Erstellt eine ZIP-Datei mit den ausgewählten Bereichen – z. B. alles, um CHAPEL auf einen anderen Server
        umzuziehen. Elementtypen sind immer enthalten.
      </p>
      <UButton
        icon="i-lucide-download"
        class="press min-h-11 w-full sm:w-auto justify-center"
        @click="exportOpen = true"
      >
        Sicherung herunterladen …
      </UButton>
    </div>

    <div class="space-y-3 border-t border-default pt-5">
      <p class="font-semibold">
        Sicherung wiederherstellen
      </p>
      <p class="text-sm text-muted">
        Ersetzt die in der Sicherung enthaltenen Bereiche auf diesem Server; alle anderen bleiben unverändert.
        Enthält die Sicherung Benutzerkonten, gelten danach deren Zugangsdaten.
      </p>
      <input
        ref="fileInput"
        type="file"
        accept="application/zip,.zip"
        class="hidden"
        @change="onFile"
      >
      <UButton
        variant="soft"
        color="error"
        icon="i-lucide-archive-restore"
        class="press min-h-11 w-full sm:w-auto justify-center"
        :loading="restoring"
        @click="fileInput?.click()"
      >
        Sicherung wiederherstellen …
      </UButton>
    </div>

    <UModal
      v-model:open="exportOpen"
      title="Was soll gesichert werden?"
      description="Elementtypen sind immer enthalten."
    >
      <template #body>
        <div class="space-y-4">
          <UCheckbox
            v-for="part in BACKUP_PARTS"
            :key="part"
            :model-value="selected.includes(part)"
            :label="BACKUP_PART_INFO[part].label"
            :description="BACKUP_PART_INFO[part].description"
            @update:model-value="toggle(part, $event)"
          />
          <UAlert
            v-if="selected.includes('users')"
            color="warning"
            variant="subtle"
            icon="i-lucide-shield-alert"
            description="Die Datei enthält dann die Passwort-Hashes aller Benutzer. Bitte sicher aufbewahren und nicht weitergeben."
          />
        </div>
      </template>
      <template #footer="{ close }">
        <div class="flex flex-col-reverse sm:flex-row gap-2 w-full sm:justify-end">
          <UButton
            variant="ghost"
            color="neutral"
            class="min-h-11 justify-center"
            @click="close()"
          >
            Abbrechen
          </UButton>
          <UButton
            icon="i-lucide-download"
            class="min-h-11 justify-center"
            :disabled="!selected.length"
            @click="startDownload"
          >
            Herunterladen
          </UButton>
        </div>
      </template>
    </UModal>

    <UModal
      v-model:open="confirmOpen"
      title="Bereiche ersetzen?"
      :dismissible="!restoring"
    >
      <template #body>
        <div
          v-if="pendingFile && pendingInfo"
          class="space-y-4 text-sm"
        >
          <p class="text-muted">
            „{{ pendingFile.name }}“ ({{ formatSize(pendingFile.size) }})<span v-if="pendingInfo.exportedAt">, erstellt am {{ formatDate(pendingInfo.exportedAt) }}</span>.
            Diese Bereiche werden auf diesem Server <strong>ersetzt</strong>:
          </p>
          <ul class="space-y-1.5">
            <li
              v-for="part in BACKUP_PARTS"
              :key="part"
              class="flex items-center gap-2"
              :class="pendingInfo.parts.includes(part) ? '' : 'text-muted'"
            >
              <UIcon
                :name="pendingInfo.parts.includes(part) ? 'i-lucide-refresh-cw' : 'i-lucide-minus'"
                class="size-4 shrink-0"
                :class="pendingInfo.parts.includes(part) ? 'text-error' : ''"
              />
              <span>
                {{ BACKUP_PART_INFO[part].label }}
                <span
                  v-if="pendingInfo.parts.includes(part) && partCount(part, pendingInfo.counts)"
                  class="text-muted"
                >({{ partCount(part, pendingInfo.counts) }})</span>
                <span v-if="!pendingInfo.parts.includes(part)"> – bleibt unverändert</span>
              </span>
            </li>
          </ul>
          <p class="text-muted">
            Elementtypen werden ergänzt bzw. aktualisiert.
            <template v-if="pendingInfo.parts.includes('users')">
              Danach gelten die Benutzerkonten aus der Sicherung – du wirst abgemeldet.
            </template>
            Das lässt sich nicht rückgängig machen.
          </p>
        </div>
      </template>
      <template #footer="{ close }">
        <div class="flex flex-col-reverse sm:flex-row gap-2 w-full sm:justify-end">
          <UButton
            variant="ghost"
            color="neutral"
            class="min-h-11 justify-center"
            :disabled="restoring"
            @click="close()"
          >
            Abbrechen
          </UButton>
          <UButton
            color="error"
            class="min-h-11 justify-center"
            :loading="restoring"
            @click="restore"
          >
            {{ restoring ? (progress < 100 ? `Hochladen … ${progress} %` : 'Wird eingespielt …') : 'Ersetzen' }}
          </UButton>
        </div>
      </template>
    </UModal>
  </div>
</template>
