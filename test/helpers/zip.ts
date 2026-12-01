import { inflateRawSync } from "node:zlib";

// A tiny zip reader for tests: the central directory lists each entry, which is stored or
// deflated. Enough to open the parts of a .docx without a dependency of its own.

const END_OF_CENTRAL_DIRECTORY = 0x06054b50;
const CENTRAL_ENTRY = 0x02014b50;
const LOCAL_HEADER = 0x04034b50;
const DEFLATED = 8;

export interface ZipEntry {
  readonly name: string;
  readonly text: string;
  /** The entry's modification time as written in the zip header (MS-DOS date and time). */
  readonly dosDate: number;
  readonly dosTime: number;
}

function endOfDirectory(bytes: Buffer): number {
  for (let at = bytes.length - 22; at >= 0; at -= 1) {
    if (bytes.readUInt32LE(at) === END_OF_CENTRAL_DIRECTORY) return at;
  }
  throw new Error("not a zip: no end of central directory");
}

export function unzip(bytes: Uint8Array): ZipEntry[] {
  const buffer = Buffer.from(bytes);
  const end = endOfDirectory(buffer);
  const count = buffer.readUInt16LE(end + 10);
  let at = buffer.readUInt32LE(end + 16);
  const entries: ZipEntry[] = [];
  for (let index = 0; index < count; index += 1) {
    if (buffer.readUInt32LE(at) !== CENTRAL_ENTRY) throw new Error("bad central directory");
    const method = buffer.readUInt16LE(at + 10);
    const dosTime = buffer.readUInt16LE(at + 12);
    const dosDate = buffer.readUInt16LE(at + 14);
    const size = buffer.readUInt32LE(at + 20);
    const nameLength = buffer.readUInt16LE(at + 28);
    const extraLength = buffer.readUInt16LE(at + 30);
    const commentLength = buffer.readUInt16LE(at + 32);
    const local = buffer.readUInt32LE(at + 42);
    const name = buffer.toString("utf8", at + 46, at + 46 + nameLength);
    if (buffer.readUInt32LE(local) !== LOCAL_HEADER) throw new Error("bad local header");
    const dataAt = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    const data = buffer.subarray(dataAt, dataAt + size);
    const raw = method === DEFLATED ? inflateRawSync(data) : data;
    entries.push({ name, text: raw.toString("utf8"), dosDate, dosTime });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

export function partText(bytes: Uint8Array, name: string): string {
  const entry = unzip(bytes).find((candidate) => candidate.name === name);
  if (entry === undefined) throw new Error(`no part ${name}`);
  return entry.text;
}
