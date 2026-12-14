import {
  type AnyPgColumn,
  boolean,
  integer,
  pgEnum,
  pgTable,
  real,
  serial,
  text,
  timestamp,
  uniqueIndex
} from 'drizzle-orm/pg-core'
import type { ItemKind, TrackCategory, TrackRenderStatus } from '../../shared/types/chapel'

export const userRoleEnum = pgEnum('user_role', ['admin', 'editor'])

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  name: text('name').notNull(),
  role: userRoleEnum('role').notNull().default('editor'),
  mustChangePassword: boolean('must_change_password').notNull().default(false),
  colorScheme: text('color_scheme').notNull().default('chapel-green'),
  appearanceMode: text('appearance_mode').notNull().default('system'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
})

export const categories = pgTable('categories', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  sortOrder: integer('sort_order').notNull().default(0)
})

export const tracks = pgTable(
  'tracks',
  {
    id: serial('id').primaryKey(),
    title: text('title').notNull(),
    composer: text('composer'),
    durationMs: integer('duration_ms'),
    category: text('category').$type<TrackCategory>().notNull().default('songSlot'),
    categoryId: integer('category_id').references(() => categories.id, {
      onDelete: 'set null'
    }),
    fileHash: text('file_hash').notNull(),
    storageKey: text('storage_key').notNull(),
    originalFilename: text('original_filename').notNull(),
    mimeType: text('mime_type').notNull(),
    fileSizeBytes: integer('file_size_bytes').notNull(),
    /** Tempo-Variante: verweist auf das Original, teilt dessen Audiodatei */
    parentTrackId: integer('parent_track_id').references((): AnyPgColumn => tracks.id, {
      onDelete: 'cascade'
    }),
    /** Wiedergabegeschwindigkeit (1 = Original), tonhöhenerhaltend beim Abspielen */
    playbackRate: real('playback_rate').notNull().default(1),
    /** Anzahl der aufgenommenen Strophen (optional) */
    verses: integer('verses'),
    /**
     * Server-seitig aufbereitete Datei (Lautheit angeglichen, bei Varianten zusätzlich gestreckt):
     * pending → rendering → ready | failed. Bis „ready“ gilt: Original + playbackRate.
     */
    renderStatus: text('render_status').$type<TrackRenderStatus>(),
    renderError: text('render_error'),
    /** Tempo, für das die gerenderte Datei erzeugt wurde */
    renderedRate: real('rendered_rate'),
    /** Kennung der Aufbereitung (Ziel-Lautheit, Kette); veraltet → neu rechnen */
    renderedProfile: text('rendered_profile'),
    renderedStorageKey: text('rendered_storage_key'),
    /** Echter SHA-256 der gerenderten Datei */
    renderedFileHash: text('rendered_file_hash'),
    renderedMimeType: text('rendered_mime_type'),
    renderedSizeBytes: integer('rendered_size_bytes'),
    renderedDurationMs: integer('rendered_duration_ms'),
    createdBy: integer('created_by').references(() => users.id, {
      onDelete: 'set null'
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  table => [uniqueIndex('tracks_file_hash_idx').on(table.fileHash)]
)

export const serviceTypes = pgTable('service_types', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
})

export const serviceTypeItems = pgTable('service_type_items', {
  id: serial('id').primaryKey(),
  serviceTypeId: integer('service_type_id')
    .notNull()
    .references(() => serviceTypes.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  kind: text('kind').$type<ItemKind>().notNull(),
  label: text('label').notNull(),
  defaultTrackId: integer('default_track_id').references(() => tracks.id, {
    onDelete: 'set null'
  }),
  /** Wiedergabe: Knopf „Ausblenden“ anbieten */
  allowFade: boolean('allow_fade').notNull().default(false),
  /** Wiedergabe: Knopf „Wiederholen“ anbieten */
  allowLoop: boolean('allow_loop').notNull().default(false)
})

export const services = pgTable('services', {
  id: serial('id').primaryKey(),
  // Vorlage gelöscht → Gottesdienst bleibt mit eigenen Schritten bestehen
  serviceTypeId: integer('service_type_id')
    .references(() => serviceTypes.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  serviceDate: timestamp('service_date', { withTimezone: true }).notNull(),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
})

export const serviceItems = pgTable('service_items', {
  id: serial('id').primaryKey(),
  serviceId: integer('service_id')
    .notNull()
    .references(() => services.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  kind: text('kind').$type<ItemKind>().notNull(),
  label: text('label').notNull(),
  trackId: integer('track_id').references(() => tracks.id, { onDelete: 'set null' }),
  allowFade: boolean('allow_fade').notNull().default(false),
  allowLoop: boolean('allow_loop').notNull().default(false)
})

export const appSettings = pgTable('app_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull()
})

export type User = typeof users.$inferSelect
export type Track = typeof tracks.$inferSelect
export type Category = typeof categories.$inferSelect
export type ServiceType = typeof serviceTypes.$inferSelect
export type ServiceTypeItem = typeof serviceTypeItems.$inferSelect
export type Service = typeof services.$inferSelect
export type ServiceItem = typeof serviceItems.$inferSelect

/** Elementtypen für Vorlagen/Gottesdienste; der Schlüssel dient auch als Bibliotheks-Kategorie */
export const elementTypes = pgTable('element_types', {
  key: text('key').primaryKey(),
  label: text('label').notNull(),
  defaultLabel: text('default_label').notNull(),
  fixed: boolean('fixed').notNull().default(false),
  color: text('color').notNull().default('neutral'),
  icon: text('icon').notNull().default('i-lucide-music'),
  sortOrder: integer('sort_order').notNull().default(0),
  builtin: boolean('builtin').notNull().default(false),
  /** Bibliothek/Track-Auswahl: innerhalb des Typs alphabetisch statt nach Änderungsdatum */
  sortAlphabetically: boolean('sort_alphabetically').notNull().default(false)
})
