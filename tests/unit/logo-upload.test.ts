import { crc32 } from "node:zlib";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ upsert: vi.fn(), current: vi.fn(), limit: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/request", () => ({ assertSameOrigin: async () => {} }));
vi.mock("@/lib/db", () => ({ db: () => ({ from: () => ({ upsert: mocks.upsert }) }) }));
vi.mock("@/lib/rooms", () => ({ currentWorkspace: mocks.current }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: mocks.limit }));

import { saveWorkspaceLogo } from "@/app/logo-actions";
import { inspectLogo } from "@/lib/logo-image";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEklEQVQImWMQqz0jVnuGAUIBACOaBX0i4k1ZAAAAAElFTkSuQmCC", "base64");
const JPEG = Buffer.from("/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAACAAIDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAB//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AJ4Agj1//9k=", "base64");
const WEBP = Buffer.from("UklGRjoAAABXRUJQVlA4IC4AAAAQAgCdASoCAAIAAUAmJaACdLoB+AH4AAPIAP7tBy/9QWhr5fjRf+pwlyDH0KAA", "base64");
const privateText = Buffer.from("Private metadata: device, artist and GPS");

function pngChunk(type: string, payload: Buffer) {
  const chunk = Buffer.alloc(payload.length + 12);
  chunk.writeUInt32BE(payload.length);
  chunk.write(type, 4);
  chunk.set(payload, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
  return chunk;
}

function jpegSegment(marker: number, payload: Buffer) {
  const header = Buffer.from([0xff, marker, 0, 0]);
  header.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([header, payload]);
}

function webpChunk(type: string, payload: Buffer) {
  const chunk = Buffer.alloc(8 + payload.length + payload.length % 2);
  chunk.write(type);
  chunk.writeUInt32LE(payload.length, 4);
  chunk.set(payload, 8);
  return chunk;
}

function webp(...chunks: Buffer[]) {
  const file = Buffer.concat([WEBP.subarray(0, 12), ...chunks]);
  file.writeUInt32LE(file.length - 8, 4);
  return file;
}

const vp8x = webpChunk("VP8X", Buffer.from([0x0c, 0, 0, 0, 1, 0, 0, 1, 0, 0]));
const srgb = pngChunk("sRGB", Buffer.from([0]));
const pngEnd = PNG.subarray(-12);
const pngPixels = PNG.subarray(54, -12);

// TIFF IFD0 with one transform and an Artist field whose string follows the IFD.
function exifWithArtist(orientation: number, endian: "little" | "big" = "little") {
  const artist = Buffer.concat([privateText, Buffer.from([0])]);
  const tiff = Buffer.from(endian === "little"
    ? "49492a000800000002001201030001000000000000003b010200000000002600000000000000"
    : "4d4d002a000000080002011200030000000100000000013b0002000000000000002600000000", "hex");
  if (endian === "little") {
    tiff.writeUInt16LE(orientation, 18);
    tiff.writeUInt32LE(artist.length, 26);
  } else {
    tiff.writeUInt16BE(orientation, 18);
    tiff.writeUInt32BE(artist.length, 26);
  }
  return Buffer.concat([tiff, artist]);
}

const exifPrefix = Buffer.from("Exif\0\0");
const onlyOrientation = (orientation: number) => Buffer.from(
  `49492a0008000000010012010300010000000${orientation}00000000000000`, "hex",
);
const jpegWithExif = (tiff: Buffer) => Buffer.concat([
  JPEG.subarray(0, 2), jpegSegment(0xe1, Buffer.concat([exifPrefix, tiff])), JPEG.subarray(2),
]);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.upsert.mockResolvedValue({ error: null });
  mocks.limit.mockResolvedValue(null);
  mocks.current.mockResolvedValue({
    workspace: { id: "workspace-a", kind: "organization", clerk_org_id: "org_a" },
    caller: { userId: "user-a", orgId: "org_a", orgRole: "org:admin" },
  });
});

async function upload(bytes: Buffer) {
  const form = new FormData();
  form.set("organization", "org_a");
  form.set("logo", new File([new Uint8Array(bytes)], "logo"));
  return saveWorkspaceLogo({}, form);
}

describe("workspace logo upload", () => {
  it.each([
    ["image/png", Buffer.concat([PNG.subarray(0, 33), ...["eXIf", "tEXt", "iTXt", "zTXt", "prIV", "iCCP", "sRGB"].map(type => pngChunk(type, privateText)), srgb, pngPixels, pngEnd, privateText]),
      Buffer.concat([PNG.subarray(0, 33), srgb, pngPixels, pngEnd])],
    ["image/jpeg", Buffer.concat([JPEG.subarray(0, 2), jpegSegment(0xe1, privateText), jpegSegment(0xed, privateText),
      JPEG.subarray(2, -2), jpegSegment(0xfe, privateText), JPEG.subarray(-2), privateText]), JPEG],
    ["image/webp", webp(vp8x, WEBP.subarray(12), webpChunk("EXIF", privateText), webpChunk("XMP ", privateText), webpChunk("junk", privateText)),
      webp(webpChunk("VP8X", Buffer.from([0, 0, 0, 0, 1, 0, 0, 1, 0, 0])), WEBP.subarray(12))],
  ] as const)("persists only rendering data for %s", async (contentType, input, expected) => {
    expect(inspectLogo(input)).toEqual({ contentType, width: 2, height: 2 });
    expect(await upload(input)).toMatchObject({ saved: true, logoKey: expect.any(String) });
    const row = mocks.upsert.mock.calls[0][0];
    expect(row).toMatchObject({ workspace_id: "workspace-a", content_type: contentType });
    const stored = Buffer.from(row.bytes.slice(2), "hex");
    expect(stored).toEqual(expected);
    expect(inspectLogo(stored)).toEqual(inspectLogo(input));
    expect(stored.includes(privateText)).toBe(false);
  });

  it.each([["little", 6], ["big", 8], ["little", 2]] as const)(
    "stores only the JPEG display orientation (%s-endian input, value %i)", async (endian, orientation) => {
      expect(await upload(jpegWithExif(exifWithArtist(orientation, endian)))).toMatchObject({ saved: true });
      expect(Buffer.from(mocks.upsert.mock.calls[0][0].bytes.slice(2), "hex")).toEqual(jpegWithExif(onlyOrientation(orientation)));
    },
  );

  it.each([["raw TIFF", Buffer.alloc(0)], ["Exif-prefixed TIFF", exifPrefix]] as const)(
    "stores only the WebP display orientation with %s and sets the matching feature flag", async (_, prefix) => {
      const input = webp(vp8x, WEBP.subarray(12), webpChunk("EXIF", Buffer.concat([prefix, exifWithArtist(8, "big")])), webpChunk("XMP ", privateText));
      const header = webpChunk("VP8X", Buffer.from([0x08, 0, 0, 0, 1, 0, 0, 1, 0, 0]));
      const expected = webp(header, WEBP.subarray(12), webpChunk("EXIF", Buffer.concat([prefix, onlyOrientation(8)])));
      expect(await upload(input)).toMatchObject({ saved: true });
      expect(Buffer.from(mocks.upsert.mock.calls[0][0].bytes.slice(2), "hex")).toEqual(expected);
    },
  );

  it("stores only the PNG display orientation in a rebuilt eXIf chunk", async () => {
    const withExif = (tiff: Buffer) => Buffer.concat([
      PNG.subarray(0, 33), pngChunk("eXIf", tiff), srgb, pngPixels, pngEnd,
    ]);
    expect(await upload(withExif(exifWithArtist(6)))).toMatchObject({ saved: true });
    expect(Buffer.from(mocks.upsert.mock.calls[0][0].bytes.slice(2), "hex")).toEqual(withExif(onlyOrientation(6)));
  });

  it.each([exifWithArtist(1), exifWithArtist(9), exifWithArtist(6).subarray(0, 20)])(
    "discards default, invalid and truncated JPEG EXIF without a replacement (%#)", async tiff => {
      expect(await upload(jpegWithExif(tiff))).toMatchObject({ saved: true });
      expect(Buffer.from(mocks.upsert.mock.calls[0][0].bytes.slice(2), "hex")).toEqual(JPEG);
    },
  );

  it("strips private WebP chunks inside an animation frame and preserves its bitstream", async () => {
    const header = webpChunk("VP8X", Buffer.from([2, 0, 0, 0, 1, 0, 0, 1, 0, 0]));
    const animation = webpChunk("ANIM", Buffer.alloc(6));
    const frameHeader = Buffer.from([0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 100, 0, 0, 0]);
    const pixels = WEBP.subarray(12);
    const input = webp(header, animation, webpChunk("ANMF", Buffer.concat([frameHeader, pixels, webpChunk("XMP ", privateText)])));
    const expected = webp(header, animation, webpChunk("ANMF", Buffer.concat([frameHeader, pixels])));
    expect(await upload(input)).toMatchObject({ saved: true });
    expect(Buffer.from(mocks.upsert.mock.calls[0][0].bytes.slice(2), "hex")).toEqual(expected);
  });

  it("refuses a truncated container even when the dimensions are readable", async () => {
    expect(inspectLogo(PNG.subarray(0, 33)).width).toBe(2);
    expect(await upload(PNG.subarray(0, 33))).toHaveProperty("error");
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
});
