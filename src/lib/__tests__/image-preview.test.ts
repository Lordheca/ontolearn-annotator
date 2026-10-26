// @vitest-environment node
// sharp works on Node buffers; jsdom (the default environment) is not needed here.
import { describe, it, expect } from "vitest";
import sharp from "sharp";
import { makePreview, previewKeyFor, PREVIEW_MAX_SIDE } from "../image-preview";

const jpeg = (width: number, height: number) =>
    sharp({ create: { width, height, channels: 3, background: { r: 200, g: 100, b: 50 } } })
        .jpeg()
        .toBuffer();

async function sizeOf(buffer: Buffer | null) {
    expect(buffer).not.toBeNull();
    const { width, height, format, channels } = await sharp(buffer!).metadata();
    return { width, height, format, channels };
}

describe("makePreview", () => {
    it("shrinks a landscape image to the maximum width", async () => {
        const { width, height, format } = await sizeOf(await makePreview(await jpeg(3000, 2000)));
        expect(format).toBe("jpeg");
        expect(width).toBe(PREVIEW_MAX_SIDE);
        expect(Math.abs(height! - 667)).toBeLessThanOrEqual(1);
    });

    it("shrinks a portrait image to the maximum height", async () => {
        const { width, height } = await sizeOf(await makePreview(await jpeg(2000, 3000)));
        expect(height).toBe(PREVIEW_MAX_SIDE);
        expect(Math.abs(width! - 667)).toBeLessThanOrEqual(1);
    });

    it("does not enlarge a small image", async () => {
        const { width, height } = await sizeOf(await makePreview(await jpeg(360, 240)));
        expect([width, height]).toEqual([360, 240]);
    });

    it("applies the EXIF orientation", async () => {
        // Orientation 6 = the camera was rotated 90°: stored 300x200, shown 200x300.
        const rotated = await sharp(await jpeg(300, 200)).withMetadata({ orientation: 6 }).jpeg().toBuffer();
        const { width, height } = await sizeOf(await makePreview(rotated));
        expect([width, height]).toEqual([200, 300]);
    });

    it("turns a transparent PNG into an opaque JPEG", async () => {
        const png = await sharp({
            create: { width: 50, height: 50, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
        }).png().toBuffer();
        const { format, channels } = await sizeOf(await makePreview(png));
        expect(format).toBe("jpeg");
        expect(channels).toBe(3);
    });

    it("returns null for types without a preview", async () => {
        const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>');
        const dzi = Buffer.from('<?xml version="1.0"?><Image TileSize="254" Format="jpg"></Image>');
        expect(await makePreview(svg)).toBeNull();
        expect(await makePreview(dzi)).toBeNull();
        expect(await makePreview(Buffer.from("not an image"))).toBeNull();
    });

    it("throws when a supported image cannot be decoded", async () => {
        const truncated = (await jpeg(800, 600)).subarray(0, 400);
        await expect(makePreview(truncated)).rejects.toThrow();
    });
});

describe("previewKeyFor", () => {
    it("maps an upload key to a .jpg under previews/", () => {
        expect(previewKeyFor("uploads/zip/src1/abc.png")).toBe("previews/zip/src1/abc.jpg");
        expect(previewKeyFor("uploads/manual/abc.JPG")).toBe("previews/manual/abc.jpg");
        expect(previewKeyFor("uploads/abc")).toBe("previews/abc.jpg");
    });

    it("rejects a key outside uploads/", () => {
        expect(() => previewKeyFor("icons/x.png")).toThrow();
    });
});