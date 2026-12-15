import type { AccordionItem } from '@nuxt/ui'

export const SETTINGS_SECTION_IDS = {
  appearance: 'appearance',
  password: 'password',
  branding: 'branding',
  legal: 'legal',
  users: 'users',
  elementTypes: 'elementTypes',
  templates: 'templates',
  backup: 'backup'
} as const

export type SettingsSectionId = typeof SETTINGS_SECTION_IDS[keyof typeof SETTINGS_SECTION_IDS]

export interface SettingsSectionDefinition extends AccordionItem {
  value: SettingsSectionId
  slot: SettingsSectionId
}

export const PERSONAL_SETTINGS_SECTIONS: SettingsSectionDefinition[] = [
  {
    label: 'Darstellung',
    value: SETTINGS_SECTION_IDS.appearance,
    slot: SETTINGS_SECTION_IDS.appearance,
    icon: 'i-lucide-palette'
  },
  {
    label: 'Passwort ändern',
    value: SETTINGS_SECTION_IDS.password,
    slot: SETTINGS_SECTION_IDS.password,
    icon: 'i-lucide-key'
  }
]

export const ADMIN_SETTINGS_SECTIONS: SettingsSectionDefinition[] = [
  {
    label: 'Elementtypen',
    value: SETTINGS_SECTION_IDS.elementTypes,
    slot: SETTINGS_SECTION_IDS.elementTypes,
    icon: 'i-lucide-shapes'
  },
  {
    label: 'Vorlagen exportieren / importieren',
    value: SETTINGS_SECTION_IDS.templates,
    slot: SETTINGS_SECTION_IDS.templates,
    icon: 'i-lucide-file-json'
  },
  {
    label: 'Branding',
    value: SETTINGS_SECTION_IDS.branding,
    slot: SETTINGS_SECTION_IDS.branding,
    icon: 'i-lucide-image'
  },
  {
    label: 'Rechtliches',
    value: SETTINGS_SECTION_IDS.legal,
    slot: SETTINGS_SECTION_IDS.legal,
    icon: 'i-lucide-scale'
  },
  {
    label: 'Sicherung',
    value: SETTINGS_SECTION_IDS.backup,
    slot: SETTINGS_SECTION_IDS.backup,
    icon: 'i-lucide-archive'
  },
  {
    label: 'Benutzerverwaltung',
    value: SETTINGS_SECTION_IDS.users,
    slot: SETTINGS_SECTION_IDS.users,
    icon: 'i-lucide-users'
  }
]

export const DEFAULT_OPEN_PERSONAL_SECTIONS = [SETTINGS_SECTION_IDS.appearance]
export const DEFAULT_OPEN_ADMIN_SECTIONS = [SETTINGS_SECTION_IDS.users]
