import { putObject, deleteObject } from "@/lib/storage";
import { makePreview, previewKeyFor } from "@/lib/image-preview";

// Shared by the two upload paths (TICKET-F1-01): the machine route used by upload.py
// and storeImageSource in src/actions/data.ts.

/**
 * Stores the preview of an original that is already in the bucket and returns its key.
 * Never throws: a preview never blocks an upload. Without a preview (unsupported type,
 * decode or storage error) it logs one line and returns null.
 */
export async function storePreview(storageKey: string, original: Buffer): Promise<string | null> {
    try {
        const preview = await makePreview(original);
        if (!preview) {
            console.warn(`No preview for ${storageKey}: image type not supported; stored without preview`);
            return null;
        }
        const previewKey = previewKeyFor(storageKey);
        await putObject(previewKey, preview, "image/jpeg");
        return previewKey;
    } catch (error) {
        console.error(`Preview failed for ${storageKey}; stored without preview:`, error);
        return null;
    }
}

/** Deletes the objects of an upload whose rows could not be created. Never throws. */
export async function deleteStoredObjects(keys: Array<string | null>): Promise<void> {
    for (const key of keys) {
        if (!key) continue;
        try {
            await deleteObject(key);
        } catch (error) {
            console.error(`Failed to delete orphaned object ${key}:`, error);
        }
    }
}
