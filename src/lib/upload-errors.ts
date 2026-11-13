/**
 * Upload errors travel from the server action to the form as a code + params,
 * and are translated in the form (Data.Form.errors.<code>), never on the server.
 */
export type UploadErrorCode =
  | 'sourceTypeNotFound'
  | 'fieldRequired'
  | 'fieldMustBeString'
  | 'fieldOneFile'
  | 'projectNotFound'
  | 'forbidden'
  | 'categoryPerImage'
  | 'noImages'
  | 'tooManyImages'
  | 'notImages'
  | 'noMultipleImages'
  | 'inactiveCategory'
  | 'storeFailed'
  | 'duplicate'
  | 'archived';

export type UploadErrorParams = Record<string, string | number>;

const PREFIX = 'UPLOAD_ERROR:';

export function uploadError(code: UploadErrorCode, params: UploadErrorParams = {}): Error {
  return new Error(PREFIX + JSON.stringify({ code, params }));
}

/** The code and params of an upload error, or null for any other message. */
export function parseUploadError(
  message: string | undefined | null,
): { code: UploadErrorCode; params: UploadErrorParams } | null {
  if (!message?.startsWith(PREFIX)) return null;
  try {
    const parsed = JSON.parse(message.slice(PREFIX.length));
    return typeof parsed?.code === 'string' ? parsed : null;
  } catch {
    return null;
  }
}