import { createReadStream, createWriteStream } from 'node:fs'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { crc32 } from 'node:zlib'

/**
 * Minimaler ZIP-Schreiber/-Leser für Sicherungen: unkomprimiert (STORE), UTF-8-Namen,
 * ZIP64 sobald Größen/Offsets 4 GB überschreiten. Audio ist bereits komprimiert, STORE
 * erlaubt Streaming mit vorab bekannter Content-Length.
 */

export interface ZipSource {
  name: string
  /** Inhalt im Speicher oder Pfad einer Datei */
  source: Buffer | string
  size: number
}

interface PlannedEntry {
  name: Buffer
  size: number
  crc: number
  offset: number
  source: Buffer | string
}

const MAX32 = 0xFFFFFFFF
const DOS_DATE = (1 << 5) | 1 // 1980-01-01

export async function fileCrc32(path: string): Promise<number> {
  let crc = 0
  for await (const chunk of createReadStream(path)) crc = crc32(chunk as Buffer, crc)
  return crc
}

function localHeader(e: PlannedEntry): Buffer {
  const zip64 = e.size >= MAX32
  const extra = zip64 ? Buffer.alloc(20) : Buffer.alloc(0)
  if (zip64) {
    extra.writeUInt16LE(0x0001, 0)
    extra.writeUInt16LE(16, 2)
    extra.writeBigUInt64LE(BigInt(e.size), 4)
    extra.writeBigUInt64LE(BigInt(e.size), 12)
  }
  const h = Buffer.alloc(30)
  h.writeUInt32LE(0x04034B50, 0)
  h.writeUInt16LE(zip64 ? 45 : 20, 4)
  h.writeUInt16LE(0x0800, 6) // UTF-8
  h.writeUInt16LE(0, 8) // STORE
  h.writeUInt16LE(0, 10)
  h.writeUInt16LE(DOS_DATE, 12)
  h.writeUInt32LE(e.crc >>> 0, 14)
  h.writeUInt32LE(zip64 ? MAX32 : e.size, 18)
  h.writeUInt32LE(zip64 ? MAX32 : e.size, 22)
  h.writeUInt16LE(e.name.length, 26)
  h.writeUInt16LE(extra.length, 28)
  return Buffer.concat([h, e.name, extra])
}

function centralHeader(e: PlannedEntry): Buffer {
  const bigSize = e.size >= MAX32
  const bigOffset = e.offset >= MAX32
  const fields: bigint[] = []
  if (bigSize) fields.push(BigInt(e.size), BigInt(e.size))
  if (bigOffset) fields.push(BigInt(e.offset))
  const extra = Buffer.alloc(fields.length ? 4 + fields.length * 8 : 0)
  if (fields.length) {
    extra.writeUInt16LE(0x0001, 0)
    extra.writeUInt16LE(fields.length * 8, 2)
    fields.forEach((v, i) => extra.writeBigUInt64LE(v, 4 + i * 8))
  }
  const zip64 = fields.length > 0
  const h = Buffer.alloc(46)
  h.writeUInt32LE(0x02014B50, 0)
  h.writeUInt16LE(zip64 ? 45 : 20, 4) // version made by
  h.writeUInt16LE(zip64 ? 45 : 20, 6) // version needed
  h.writeUInt16LE(0x0800, 8)
  h.writeUInt16LE(0, 10)
  h.writeUInt16LE(0, 12)
  h.writeUInt16LE(DOS_DATE, 14)
  h.writeUInt32LE(e.crc >>> 0, 16)
  h.writeUInt32LE(bigSize ? MAX32 : e.size, 20)
  h.writeUInt32LE(bigSize ? MAX32 : e.size, 24)
  h.writeUInt16LE(e.name.length, 28)
  h.writeUInt16LE(extra.length, 30)
  h.writeUInt32LE(bigOffset ? MAX32 : e.offset, 42)
  return Buffer.concat([h, e.name, extra])
}

function endRecords(count: number, centralSize: number, centralOffset: number): Buffer {
  const zip64 = count >= 0xFFFF || centralSize >= MAX32 || centralOffset >= MAX32
  const parts: Buffer[] = []
  if (zip64) {
    const rec = Buffer.alloc(56)
    rec.writeUInt32LE(0x06064B50, 0)
    rec.writeBigUInt64LE(44n, 4)
    rec.writeUInt16LE(45, 12)
    rec.writeUInt16LE(45, 14)
    rec.writeBigUInt64LE(BigInt(count), 24)
    rec.writeBigUInt64LE(BigInt(count), 32)
    rec.writeBigUInt64LE(BigInt(centralSize), 40)
    rec.writeBigUInt64LE(BigInt(centralOffset), 48)
    const locator = Buffer.alloc(20)
    locator.writeUInt32LE(0x07064B50, 0)
    locator.writeBigUInt64LE(BigInt(centralOffset + centralSize), 8)
    locator.writeUInt32LE(1, 16)
    parts.push(rec, locator)
  }
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054B50, 0)
  end.writeUInt16LE(zip64 ? 0xFFFF : count, 8)
  end.writeUInt16LE(zip64 ? 0xFFFF : count, 10)
  end.writeUInt32LE(zip64 ? MAX32 : centralSize, 12)
  end.writeUInt32LE(zip64 ? MAX32 : centralOffset, 16)
  parts.push(end)
  return Buffer.concat(parts)
}

/** Plant das Archiv (Prüfsummen, Offsets) und liefert Stream + exakte Größe. */
export async function createZipStream(sources: ZipSource[]) {
  const entries: PlannedEntry[] = []
  let offset = 0
  for (const s of sources) {
    const entry: PlannedEntry = {
      name: Buffer.from(s.name, 'utf8'),
      size: s.size,
      crc: Buffer.isBuffer(s.source) ? crc32(s.source) : await fileCrc32(s.source),
      offset,
      source: s.source
    }
    entries.push(entry)
    offset += localHeader(entry).length + entry.size
  }
  const centralHeaders = entries.map(centralHeader)
  const centralSize = centralHeaders.reduce((sum, h) => sum + h.length, 0)
  const end = endRecords(entries.length, centralSize, offset)
  const size = offset + centralSize + end.length

  async function* generate() {
    for (const entry of entries) {
      yield localHeader(entry)
      if (Buffer.isBuffer(entry.source)) yield entry.source
      else yield* createReadStream(entry.source)
    }
    yield* centralHeaders
    yield end
  }

  return { stream: Readable.from(generate()), size }
}

/** Liest einen Byte-Strom stückweise in genau angeforderten Längen. */
class ByteReader {
  private chunks: Buffer[] = []
  private buffered = 0
  private done = false
  private readonly iterator: AsyncIterator<Buffer | Uint8Array | string>

  constructor(input: AsyncIterable<Buffer | Uint8Array | string>) {
    this.iterator = input[Symbol.asyncIterator]()
  }

  private async fill(): Promise<boolean> {
    if (this.done) return false
    const { value, done } = await this.iterator.next()
    if (done) {
      this.done = true
      return false
    }
    const buf = typeof value === 'string' ? Buffer.from(value) : Buffer.from(value)
    this.chunks.push(buf)
    this.buffered += buf.length
    return true
  }

  private take(n: number): Buffer {
    const all = this.chunks.length === 1 ? this.chunks[0]! : Buffer.concat(this.chunks)
    const out = all.subarray(0, n)
    const rest = all.subarray(n)
    this.chunks = rest.length ? [rest] : []
    this.buffered = rest.length
    return out
  }

  /** Genau n Bytes; null bei sauberem Ende vor dem ersten Byte */
  async read(n: number): Promise<Buffer | null> {
    while (this.buffered < n) {
      if (!(await this.fill())) {
        if (this.buffered === 0) return null
        throw new Error('ZIP-Datei ist unvollständig')
      }
    }
    return this.take(n)
  }

  /** Gibt genau n Bytes in Stücken an den Empfänger weiter. */
  async* stream(n: number): AsyncGenerator<Buffer> {
    let left = n
    while (left > 0) {
      if (!this.buffered && !(await this.fill())) throw new Error('ZIP-Datei ist unvollständig')
      const part = this.take(Math.min(left, this.buffered))
      left -= part.length
      yield part
    }
  }
}

export interface ZipEntryInfo {
  name: string
  size: number
}

/**
 * Liest ein (von {@link createZipStream} erzeugtes) STORE-Archiv sequentiell aus einem Strom.
 * `target(entry)` liefert den Zielpfad (oder null zum Überspringen bzw. 'memory' für Puffer).
 * Prüft die CRC-32 jedes Eintrags.
 */
export async function extractZipStream(
  input: AsyncIterable<Buffer | Uint8Array | string>,
  target: (entry: ZipEntryInfo) => string | 'memory' | null,
  onMemory: (entry: ZipEntryInfo, data: Buffer) => void
) {
  const reader = new ByteReader(input)
  let count = 0
  for (;;) {
    const sigBuf = await reader.read(4)
    if (!sigBuf) break
    const sig = sigBuf.readUInt32LE(0)
    if (sig !== 0x04034B50) {
      if (sig === 0x02014B50 || sig === 0x06054B50 || sig === 0x06064B50) break // Verzeichnis erreicht
      throw new Error('Keine gültige ZIP-Datei')
    }
    const h = (await reader.read(26))!
    const flags = h.readUInt16LE(2)
    const method = h.readUInt16LE(4)
    const crc = h.readUInt32LE(10)
    let size = h.readUInt32LE(18)
    const nameLen = h.readUInt16LE(22)
    const extraLen = h.readUInt16LE(24)
    const name = (await reader.read(nameLen))!.toString((flags & 0x0800) ? 'utf8' : 'latin1')
    const extra = extraLen ? (await reader.read(extraLen))! : Buffer.alloc(0)
    if (flags & 0x0008 || method !== 0) {
      throw new Error('Diese ZIP-Datei wurde verändert oder neu gepackt – bitte die Original-Sicherung von CHAPEL verwenden')
    }
    if (size === MAX32) {
      for (let o = 0; o + 4 <= extra.length;) {
        const id = extra.readUInt16LE(o)
        const len = extra.readUInt16LE(o + 2)
        if (id === 0x0001) size = Number(extra.readBigUInt64LE(o + 4))
        o += 4 + len
      }
    }

    const info = { name, size }
    const dest = name.endsWith('/') ? null : target(info)
    let actual = 0
    if (dest === 'memory') {
      const parts: Buffer[] = []
      for await (const part of reader.stream(size)) {
        actual = crc32(part, actual)
        parts.push(part)
      }
      if ((actual >>> 0) !== crc) throw new Error(`Prüfsumme falsch: ${name}`)
      onMemory(info, Buffer.concat(parts))
    } else if (dest) {
      await pipeline(async function* () {
        for await (const part of reader.stream(size)) {
          actual = crc32(part, actual)
          yield part
        }
      }, createWriteStream(dest))
      if ((actual >>> 0) !== crc) throw new Error(`Prüfsumme falsch: ${name}`)
    } else {
      for await (const _ of reader.stream(size)) { /* überspringen */ }
    }
    count++
  }
  if (!count) throw new Error('Keine gültige ZIP-Datei')
}
