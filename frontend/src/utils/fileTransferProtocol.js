import { MAX_FILES, MAX_FILE_SIZE, MAX_TOTAL_SIZE } from './fileValidation.js'

export const CHUNK_SIZE = 64 * 1024 // 64 KB, the largest message SCTP sends without splitting
export const READ_AHEAD = 1024 * 1024 // Read 1 MB, then push 64 KB slices with no extra await
// A 512 KB window drains in one network round trip and caps relay speed near 4 MB/s.
// Keep several megabytes queued so the link stays full.
export const LOW_WATER_MARK = 4 * 1024 * 1024
export const HIGH_WATER_MARK = 16 * 1024 * 1024

/**
 * Format transfer speed in bytes/sec into a readable string.
 */
export function formatSpeed(bytesPerSec) {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0 B/s'
  if (bytesPerSec < 1024) return `${Math.round(bytesPerSec)} B/s`
  if (bytesPerSec < 1024 ** 2) return `${(bytesPerSec / 1024).toFixed(1)} KB/s`
  return `${(bytesPerSec / 1024 ** 2).toFixed(2)} MB/s`
}

const WINDOWS_RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i

/**
 * Sanitize an untrusted filename before displaying or saving to disk.
 * - Extracts basename to block path traversal (../, ..\)
 * - Removes ASCII control characters and filesystem-unsafe characters
 * - Guards against Windows reserved device names
 * - Preserves spaces, extensions, and safe special characters
 */
export function sanitizeFilename(rawName) {
  if (typeof rawName !== 'string') return 'download'

  // Take basename across both POSIX and Windows separators
  const base = rawName.split(/[\\/]/).pop() || ''

  let cleaned = base
    // Remove control characters (0x00 - 0x1F, 0x7F)
    .replace(/[\u0000-\u001f\u007f]/g, '')
    // Replace filesystem-reserved characters
    .replace(/[<>:"/\\|?*]/g, '_')
    // Strip leading dots/spaces to avoid hidden/relative files
    .replace(/^[.\s]+/, '')
    .trim()

  if (!cleaned) {
    return 'download'
  }

  if (WINDOWS_RESERVED_NAMES.test(cleaned)) {
    cleaned = `_${cleaned}`
  }

  if (cleaned.length > 255) {
    const dotIdx = cleaned.lastIndexOf('.')
    if (dotIdx > 0 && cleaned.length - dotIdx <= 16) {
      const ext = cleaned.slice(dotIdx)
      cleaned = cleaned.slice(0, 255 - ext.length) + ext
    } else {
      cleaned = cleaned.slice(0, 255)
    }
  }

  return cleaned
}

/**
 * Validate incoming file-start metadata on the receiver side.
 * Enforces max 20 files, max 100 MB individual size, and max 100 MB combined size.
 */
export function validateIncomingFileMeta(meta, receivedCount, accumulatedBytes) {
  if (!meta || typeof meta !== 'object') {
    return { valid: false, error: 'Invalid file metadata received.' }
  }

  const rawName = typeof meta.name === 'string' ? meta.name.trim() : ''
  if (!rawName || rawName.length > 512) {
    return { valid: false, error: 'Received file has an invalid filename.' }
  }
  const name = sanitizeFilename(rawName)

  const size = meta.size
  if (typeof size !== 'number' || !Number.isFinite(size) || size < 0) {
    return { valid: false, error: `Invalid file size for "${name}".` }
  }

  if (size > MAX_FILE_SIZE) {
    return {
      valid: false,
      error: `"${name}" exceeds the 100 MB individual file size limit.`,
    }
  }

  if (receivedCount >= MAX_FILES) {
    return {
      valid: false,
      error: `Transfer exceeds the maximum ${MAX_FILES} files per session limit.`,
    }
  }

  if (accumulatedBytes + size > MAX_TOTAL_SIZE) {
    return {
      valid: false,
      error: `Transfer exceeds the 100 MB combined session size limit.`,
    }
  }

  return {
    valid: true,
    name,
    size,
    type:
      typeof meta.mimeType === 'string' && meta.mimeType.trim()
        ? meta.mimeType.trim()
        : 'application/octet-stream',
  }
}

/**
 * Fallback Blob-based browser download.
 */
export function triggerBlobDownload(blob, filename) {
  const safeName = sanitizeFilename(filename)
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = safeName
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/**
 * Stream Blob to disk using File System Access API when available,
 * falling back to Blob-based download otherwise.
 * Preserves original filename and extension.
 */
export async function saveFileToDisk(blob, filename) {
  const safeName = sanitizeFilename(filename)
  if (!blob || typeof blob.size !== 'number') {
    throw new Error(`File data for "${safeName}" is unavailable or corrupted.`)
  }

  if (typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function') {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: safeName,
      })
      const writable = await handle.createWritable()
      await blob.stream().pipeTo(writable)
      return { saved: true, cancelled: false }
    } catch (err) {
      if (err?.name === 'AbortError') {
        return { saved: false, cancelled: true }
      }
      // Fall back to standard Blob download if picker fails
    }
  }

  triggerBlobDownload(blob, safeName)
  return { saved: true, cancelled: false }
}

