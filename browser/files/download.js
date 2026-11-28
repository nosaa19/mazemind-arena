// Saving a file to the user's computer (AC-42 Export). The text becomes a Blob behind an object URL, a temporary
// <a download> is clicked, and the URL is revoked shortly afterwards (revoking in the same task can cancel the
// download in some browsers). Nothing leaves the machine.

const REVOKE_DELAY_MS = 1000;

/**
 * @param {string} fileName
 * @param {string} text
 * @param {{ type?: string }} [options]
 * @param {{ document?: Document, URL?: typeof URL, Blob?: typeof Blob, setTimeout?: typeof setTimeout }} [deps]
 *   the browser globals, injectable for tests
 * @returns {{ ok: true } | { ok: false, error: { code: 'download_failed', message: string } }}
 */
export function downloadText(fileName, text, { type = 'application/json' } = {}, deps = {}) {
  const doc = deps.document ?? document;
  const Url = deps.URL ?? URL;
  const BlobCtor = deps.Blob ?? Blob;
  const later = deps.setTimeout ?? ((fn, ms) => setTimeout(fn, ms));
  let url = null;
  try {
    url = Url.createObjectURL(new BlobCtor([text], { type }));
    const link = doc.createElement('a');
    link.href = url;
    link.download = fileName;
    link.rel = 'noopener';
    link.hidden = true;
    doc.body.append(link);
    link.click();
    link.remove();
    const created = url;
    later(() => Url.revokeObjectURL(created), REVOKE_DELAY_MS);
    return { ok: true };
  } catch {
    if (url !== null) Url.revokeObjectURL(url);
    return { ok: false, error: { code: 'download_failed', message: `“${fileName}” could not be saved.` } };
  }
}
