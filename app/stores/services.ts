import { defineStore } from 'pinia'

import type { ServiceDto, ServiceTypeDto } from '#shared/types/chapel'

/** Kalendertag (YYYY-MM-DD) eines Gottesdienstes, wie beim Anlegen gespeichert */
function dayKey(iso: string) {
  return iso.slice(0, 10)
}

function todayKey() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

/**
 * Anstehende Gottesdienste (ab heute) zuerst, der nächste oben;
 * vergangene danach, der zuletzt gehaltene zuerst.
 */
export function sortServicesByDate(list: ServiceDto[]): ServiceDto[] {
  const today = todayKey()
  return [...list].sort((a, b) => {
    const da = dayKey(a.serviceDate)
    const db = dayKey(b.serviceDate)
    const pastA = da < today
    const pastB = db < today
    if (pastA !== pastB) return pastA ? 1 : -1
    if (da !== db) return (da < db ? -1 : 1) * (pastA ? -1 : 1)
    return compareNames(a.name, b.name)
  })
}

export const useServicesStore = defineStore('services', () => {
  const services = ref<ServiceDto[]>([])
  const serviceTypes = ref<ServiceTypeDto[]>([])
  const loading = ref(false)

  async function fetchServices() {
    loading.value = true
    try {
      services.value = sortServicesByDate(await $fetch<ServiceDto[]>('/api/services'))
    } finally {
      loading.value = false
    }
  }

  async function fetchServiceTypes() {
    serviceTypes.value = await $fetch<ServiceTypeDto[]>('/api/service-types')
  }

  function upsertService(service: ServiceDto) {
    const idx = services.value.findIndex(s => s.id === service.id)
    if (idx >= 0) services.value[idx] = service
    else services.value.push(service)
    services.value = sortServicesByDate(services.value)
  }

  function removeService(id: number) {
    services.value = services.value.filter(s => s.id !== id)
  }

  function upsertServiceType(type: ServiceTypeDto) {
    const idx = serviceTypes.value.findIndex(t => t.id === type.id)
    if (idx >= 0) serviceTypes.value[idx] = type
    else serviceTypes.value.push(type)
    serviceTypes.value.sort((x, y) => compareNames(x.name, y.name))
  }

  function removeServiceType(id: number) {
    serviceTypes.value = serviceTypes.value.filter(t => t.id !== id)
  }

  return {
    services,
    serviceTypes,
    loading,
    fetchServices,
    fetchServiceTypes,
    upsertService,
    removeService,
    upsertServiceType,
    removeServiceType
  }
})
