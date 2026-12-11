import { crc32 } from "node:zlib";

/** Header inspection only: the browser decodes the raster, never an SVG/script. */
export const MAX_LOGO_BYTES = 256 * 1024;
export const MAX_LOGO_SIDE = 1024;
const invalidLogo = (): never => { throw new Error("Use a PNG, JPEG or WebP up to 256 KB and 1024 pixels on its longest side."); };

const jpegFrames = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
export function inspectLogo(bytes: Uint8Array): { contentType: "image/png" | "image/jpeg" | "image/webp"; width: number; height: number } {
  const fail = invalidLogo;
  if (!bytes.length || bytes.length > MAX_LOGO_BYTES) return fail();
  const b = Buffer.from(bytes);
  const result = (contentType: "image/png" | "image/jpeg" | "image/webp", width: number, height: number) => {
    if (width < 1 || height < 1 || Math.max(width, height) > MAX_LOGO_SIDE) return fail();
    return { contentType, width, height };
  };
  if (b.length >= 33 && b.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
    && b.readUInt32BE(8) === 13 && b.toString("latin1", 12, 16) === "IHDR") {
    return result("image/png", b.readUInt32BE(16), b.readUInt32BE(20));
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let at = 2;
    while (at < b.length) {
      if (b[at++] !== 0xff) return fail();
      while (b[at] === 0xff) at++;
      const marker = b[at++];
      if (marker === undefined || marker === 0xda || marker === 0xd9) return fail();
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (at + 2 > b.length) return fail();
      const length = b.readUInt16BE(at);
      if (length < 2 || at + length > b.length) return fail();
      if (jpegFrames.has(marker)) {
        if (length < 8) return fail();
        return result("image/jpeg", b.readUInt16BE(at + 5), b.readUInt16BE(at + 3));
      }
      at += length;
    }
  }
  if (b.length >= 25 && b.toString("latin1",0,4) === "RIFF" && b.toString("latin1",8,12) === "WEBP"
    && b.readUInt32LE(4) + 8 === b.length) {
    const kind = b.toString("latin1",12,16), length = b.readUInt32LE(16);
    if (20 + length > b.length) return fail();
    if (kind === "VP8X" && length === 10 && b.length >= 30) {
      return result("image/webp", 1 + b.readUIntLE(24,3), 1 + b.readUIntLE(27,3));
    }
    if (kind === "VP8L" && length >= 5 && b[20] === 0x2f) {
      const bits = b.readUInt32LE(21);
      return result("image/webp", (bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
    }
    if (kind === "VP8 " && length >= 10 && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) {
      return result("image/webp", b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff);
    }
  }
  return fail();
}

const exifId = Buffer.from("Exif\0\0");

/** Read the primary image's inline SHORT Orientation in TIFF IFD0. */
function readExifOrientation(tiff: Buffer): number | undefined {
  if (tiff.length < 8) return;
  const byteOrder = tiff.toString("latin1", 0, 2);
  if (byteOrder !== "II" && byteOrder !== "MM") return;
  const little = byteOrder === "II";
  const read16 = (at: number) => little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at);
  const read32 = (at: number) => little ? tiff.readUInt32LE(at) : tiff.readUInt32BE(at);
  if (read16(2) !== 42) return;
  const directory = read32(4);
  if (directory < 8 || directory + 2 > tiff.length) return;
  const first = directory + 2;
  const end = first + 12 * read16(directory);
  if (end + 4 > tiff.length) return;
  for (let at = first; at < end; at += 12) {
    if (read16(at) !== 0x0112 || read16(at + 2) !== 3 || read32(at + 4) !== 1) continue;
    const orientation = read16(at + 8);
    if (orientation >= 1 && orientation <= 8) return orientation;
  }
}

function orientationExif(orientation: number): Buffer {
  const tiff = Buffer.from([
    0x49, 0x49, 42, 0, 8, 0, 0, 0, // Little-endian TIFF header, IFD0 at byte 8.
    1, 0,                             // One IFD entry.
    0x12, 0x01, 3, 0, 1, 0, 0, 0,    // Orientation, SHORT, count 1.
    0, 0, 0, 0,                       // Inline value and padding.
    0, 0, 0, 0,                       // No next IFD or thumbnail.
  ]);
  tiff.writeUInt16LE(orientation, 18);
  return tiff;
}

const pngRasterChunks = new Set(["IHDR", "PLTE", "IDAT", "IEND", "fdAT"]);
const pngRenderingSizes: Record<string, readonly number[]> = {
  bKGD: [1, 2, 6], sBIT: [1, 2, 3, 4], cHRM: [32], gAMA: [4],
  sRGB: [1], cICP: [4], mDCV: [24], cLLI: [8], acTL: [8], fcTL: [26],
};

function stripPng(bytes: Buffer): Buffer {
  const parts = [bytes.subarray(0, 8)];
  let hasPixels = false;
  let sawExif = false;
  for (let at = 8; at + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(at);
    const kind = bytes.toString("latin1", at + 4, at + 8);
    const end = at + length + 12;
    if (end > bytes.length) return invalidLogo();
    const transparency = kind === "tRNS" && length > 0 && length <= 256;
    if (pngRasterChunks.has(kind) || transparency || (Object.hasOwn(pngRenderingSizes, kind) && pngRenderingSizes[kind].includes(length))) {
      parts.push(bytes.subarray(at, end));
    }
    if (kind === "eXIf" && !sawExif && crc32(bytes.subarray(at + 4, end - 4)) === bytes.readUInt32BE(end - 4)) {
      sawExif = true;
      const orientation = readExifOrientation(bytes.subarray(at + 8, end - 4));
      if (orientation && orientation > 1) {
        const tiff = orientationExif(orientation);
        const chunk = Buffer.alloc(12 + tiff.length);
        chunk.writeUInt32BE(tiff.length);
        chunk.write("eXIf", 4);
        tiff.copy(chunk, 8);
        chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
        parts.push(chunk);
      }
    }
    if (kind === "IDAT") hasPixels = true;
    if (kind === "IEND") return hasPixels && length === 0 ? Buffer.concat(parts) : invalidLogo();
    at = end;
  }
  return invalidLogo();
}

const jpegRendering = new Set([...jpegFrames, 0xc4, 0xcc, 0xda, 0xdb, 0xdc, 0xdd, 0xde, 0xdf]);

/** Skip entropy data, including stuffed FF bytes and restart markers. A
 * progressive JPEG can have several scans with segments between them. */
function jpegScanEnd(bytes: Buffer, at: number): number {
  for (;;) {
    const start = bytes.indexOf(0xff, at);
    if (start < 0) return invalidLogo();
    at = start + 1;
    while (bytes[at] === 0xff) at++;
    const marker = bytes[at++];
    if (marker !== 0 && !(marker >= 0xd0 && marker <= 0xd7)) return start;
  }
}

function stripJpeg(bytes: Buffer): Buffer {
  const parts = [bytes.subarray(0, 2)];
  let hasScan = false;
  let orientation: number | undefined;
  for (let at = 2; at < bytes.length;) {
    if (bytes[at++] !== 0xff) return invalidLogo();
    while (bytes[at] === 0xff) at++;
    const start = at - 1;
    const marker = bytes[at++];
    if (marker === 0xd9) return hasScan ? Buffer.concat([...parts, bytes.subarray(start, at)]) : invalidLogo();
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (marker === 0 || marker === 0xd8 || at + 2 > bytes.length) return invalidLogo();
    const length = bytes.readUInt16BE(at);
    const end = at + length;
    if (length < 2 || end > bytes.length) return invalidLogo();
    if (jpegRendering.has(marker)) parts.push(bytes.subarray(start, end));
    if (marker === 0xe1 && !hasScan && orientation === undefined) {
      const payload = bytes.subarray(at + 2, end);
      if (payload.subarray(0, exifId.length).equals(exifId)) {
        orientation = readExifOrientation(payload.subarray(exifId.length));
        if (orientation && orientation > 1) {
          const tiff = orientationExif(orientation);
          parts.push(Buffer.concat([Buffer.from([0xff, 0xe1, 0, 2 + exifId.length + tiff.length]), exifId, tiff]));
        }
      }
    }
    // Preserve the decoder's color interpretation, with no thumbnail,
    // density fields or application data from the upload.
    if (marker === 0xe0 && length >= 16 && bytes.toString("latin1", at + 2, at + 7) === "JFIF\0") {
      parts.push(Buffer.from([0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]));
    }
    if (marker === 0xee && length >= 14 && bytes.toString("latin1", at + 2, at + 7) === "Adobe" && bytes[at + 13] <= 2) {
      parts.push(Buffer.from([0xff, 0xee, 0, 14, 0x41, 0x64, 0x6f, 0x62, 0x65, 0, 100, 0, 0, 0, 0, bytes[at + 13]]));
    }
    at = end;
    if (marker === 0xda || (marker === 0xdc && hasScan)) {
      hasScan = true;
      at = jpegScanEnd(bytes, end);
      parts.push(bytes.subarray(end, at));
    }
  }
  return invalidLogo();
}

function webpChunk(kind: string, payload: Buffer): Buffer {
  // RIFF uses a zero padding byte for odd-size chunks.
  const chunk = Buffer.alloc(8 + payload.length + payload.length % 2);
  chunk.write(kind);
  chunk.writeUInt32LE(payload.length, 4);
  payload.copy(chunk, 8);
  return chunk;
}

const webpExifFlag = 0x08;

function stripWebpChunks(bytes: Buffer, frame = false): Buffer[] {
  const parts: Buffer[] = [];
  let hasPixels = false;
  let exifHeader: Buffer | undefined;
  for (let at = 0; at < bytes.length;) {
    if (at + 8 > bytes.length) return invalidLogo();
    const kind = bytes.toString("latin1", at, at + 4);
    const length = bytes.readUInt32LE(at + 4);
    const end = at + 8 + length;
    const next = end + length % 2;
    if (next > bytes.length) return invalidLogo();
    const payload = bytes.subarray(at + 8, end);
    if (kind === "VP8 " || kind === "VP8L" || kind === "ALPH") {
      parts.push(webpChunk(kind, payload));
      if (kind !== "ALPH") hasPixels = true;
    } else if (!frame && kind === "VP8X" && length === 10) {
      const header = Buffer.from(payload);
      header[0] &= 0x12; // Keep alpha and animation, and add EXIF only if rebuilt.
      header.fill(0, 1, 4);
      const chunk = webpChunk(kind, header);
      if (at === 0 && (payload[0] & webpExifFlag)) exifHeader = chunk;
      parts.push(chunk);
    } else if (kind === "EXIF" && exifHeader) {
      const prefixed = payload.subarray(0, exifId.length).equals(exifId);
      const orientation = readExifOrientation(prefixed ? payload.subarray(exifId.length) : payload);
      if (orientation && orientation > 1) {
        const tiff = orientationExif(orientation);
        exifHeader[8] |= webpExifFlag;
        parts.push(webpChunk(kind, prefixed ? Buffer.concat([exifId, tiff]) : tiff));
      }
      exifHeader = undefined;
    } else if (!frame && kind === "ANIM" && length === 6) {
      parts.push(webpChunk(kind, payload));
    } else if (!frame && kind === "ANMF" && length >= 16) {
      const pixels = stripWebpChunks(payload.subarray(16), true);
      parts.push(webpChunk(kind, Buffer.concat([payload.subarray(0, 16), ...pixels])));
      hasPixels = true;
    }
    at = next;
  }
  return hasPixels ? parts : invalidLogo();
}

function stripWebp(bytes: Buffer): Buffer {
  const header = Buffer.from(bytes.subarray(0, 12));
  const result = Buffer.concat([header, ...stripWebpChunks(bytes.subarray(12))]);
  result.writeUInt32LE(result.length - 8, 4);
  return result;
}

/** Keep the raster and its format's rendering controls. Embedded profiles,
 * comments, thumbnails, private chunks and trailing bytes are discarded. */
export function sanitizeLogo(bytes: Buffer) {
  const image = inspectLogo(bytes);
  const cleaned = image.contentType === "image/png" ? stripPng(bytes)
    : image.contentType === "image/jpeg" ? stripJpeg(bytes)
    : stripWebp(bytes);
  const result = inspectLogo(cleaned);
  if (result.contentType !== image.contentType || result.width !== image.width || result.height !== image.height) return invalidLogo();
  return { bytes: cleaned, contentType: image.contentType };
}
