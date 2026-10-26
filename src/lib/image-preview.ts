import sharp from "sharp";

// Preview image of an uploaded picture (TICKET-F1-01): a JPEG whose longest side is at
// most PREVIEW_MAX_SIDE, for places that show an image small and without regions. The
// original is always kept as DataFile.filePath; anything that draws regions uses it,
// because region coordinates are pixels of the original.

export const PREVIEW_MAX_SIDE = 1000;
export const PREVIEW_QUALITY = 85;

// Raster formats sharp decodes and the upload paths accept. svg (sharp would rasterize
// it), dzi (an XML descriptor) and formats sharp cannot read (bmp) get no preview.
const PREVIEW_FORMATS = new Set(["jpeg", "png", "webp", "gif", "tiff"]);

/**
 * Returns the JPEG preview of an image, or null when the type is not supported
 * (svg, dzi, bmp, not an image). Throws when a supported image cannot be decoded.
 */
export async function makePreview(buffer: Buffer): Promise<Buffer | null> {
    let format: string | undefined;
    try {
        format = (await sharp(buffer).metadata()).format;
    } catch {
        return null; // sharp does not recognise the bytes as an image
    }
    if (!format || !PREVIEW_FORMATS.has(format)) {
        return null;
    }

    return sharp(buffer)
        .rotate() // applies the EXIF orientation, as the browser does with the original
        .resize({
            width: PREVIEW_MAX_SIDE,
            height: PREVIEW_MAX_SIDE,
            fit: "inside",
            withoutEnlargement: true,
        })
        .flatten({ background: "#ffffff" }) // JPEG has no alpha channel
        .jpeg({ quality: PREVIEW_QUALITY })
        .toBuffer();
}

/** uploads/zip/<sourceId>/<uuid>.png -> previews/zip/<sourceId>/<uuid>.jpg */
export function previewKeyFor(storageKey: string): string {
    const prefix = "uploads/";
    if (!storageKey.startsWith(prefix)) {
        throw new Error(`Not an upload storage key: ${storageKey}`);
    }
    const rest = storageKey.slice(prefix.length);
    const dot = rest.lastIndexOf(".");
    const base = dot > rest.lastIndexOf("/") ? rest.slice(0, dot) : rest;
    return `previews/${base}.jpg`;
}