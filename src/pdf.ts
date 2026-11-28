/**
 * Browser-side PDF loading. Imported lazily so pdf.js only downloads when
 * the first file is added.
 *
 * Uses pdf.js's "legacy" build: the modern build relies on very recent APIs
 * (Promise.withResolvers, Promise.try, ...) that older iOS Safari, iOS
 * WebViews and Android System WebViews don't have yet.
 */
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerSrc from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { extractPages, type ProgressCallback } from './extract';

GlobalWorkerOptions.workerSrc = workerSrc;

export async function extractPdfText(data: ArrayBuffer, onProgress?: ProgressCallback): Promise<string[]> {
  // pdf.js transfers the buffer to its worker, so hand it a copy.
  const task = getDocument({ data: new Uint8Array(data.slice(0)), isEvalSupported: false });
  let doc;
  try {
    doc = await task.promise;
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'PasswordException') throw new Error('This PDF is password-protected, which isn’t supported yet.');
    if (name === 'InvalidPDFException') throw new Error('This file doesn’t look like a valid PDF.');
    throw err;
  }
  try {
    return await extractPages(doc, onProgress);
  } finally {
    await doc.destroy();
  }
}
