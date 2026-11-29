export const MAX_FILES = 20
export const MAX_FILE_SIZE = 100 * 1024 * 1024 // 100 MB
export const MAX_TOTAL_SIZE = 100 * 1024 * 1024 // 100 MB

/**
 * Format byte count into a human-readable string.
 */
export function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`
}

/**
 * Extract lowercase extension from a file name.
 */
function getExtension(name = '') {
  const idx = name.lastIndexOf('.')
  if (idx <= 0 || idx === name.length - 1) return ''
  return name.slice(idx + 1).toLowerCase()
}

const DOC_EXTENSIONS = new Set([
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx',
  'txt', 'md', 'csv', 'rtf', 'odt', 'ods', 'odp',
])
const ARCHIVE_EXTENSIONS = new Set(['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz'])
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'avif', 'heic'])
const VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'mov', 'avi', 'mkv', 'm4v', 'flv'])
const AUDIO_EXTENSIONS = new Set(['mp3', 'wav', 'ogg', 'flac', 'aac', 'm4a', 'wma'])
const CODE_EXTENSIONS = new Set(['js', 'jsx', 'ts', 'tsx', 'json', 'html', 'css', 'py', 'java', 'c', 'cpp', 'go', 'rs', 'xml', 'yaml', 'yml'])

/**
 * Determine file category, display type label, and badge/icon styling.
 */
export function getFileTypeInfo(file) {
  const mime = (file?.type || '').toLowerCase()
  const ext = getExtension(file?.name || '')

  if (mime.startsWith('image/') || IMAGE_EXTENSIONS.has(ext)) {
    const sub = mime.startsWith('image/') ? mime.split('/')[1] : ext
    return {
      category: 'image',
      label: `Image${sub ? ` (${sub.toUpperCase()})` : ''}`,
      colorClass: 'text-pink-400 bg-pink-400/10',
    }
  }

  if (mime.startsWith('video/') || VIDEO_EXTENSIONS.has(ext)) {
    const sub = mime.startsWith('video/') ? mime.split('/')[1] : ext
    return {
      category: 'video',
      label: `Video${sub ? ` (${sub.toUpperCase()})` : ''}`,
      colorClass: 'text-purple-400 bg-purple-400/10',
    }
  }

  if (mime.startsWith('audio/') || AUDIO_EXTENSIONS.has(ext)) {
    const sub = mime.startsWith('audio/') ? mime.split('/')[1] : ext
    return {
      category: 'audio',
      label: `Audio${sub ? ` (${sub.toUpperCase()})` : ''}`,
      colorClass: 'text-yellow-400 bg-yellow-400/10',
    }
  }

  if (
    mime.includes('zip') ||
    mime.includes('tar') ||
    mime.includes('rar') ||
    mime.includes('compressed') ||
    ARCHIVE_EXTENSIONS.has(ext)
  ) {
    return {
      category: 'archive',
      label: `Archive${ext ? ` (${ext.toUpperCase()})` : ''}`,
      colorClass: 'text-orange-400 bg-orange-400/10',
    }
  }

  if (
    mime === 'application/pdf' ||
    mime.startsWith('text/') ||
    mime.includes('word') ||
    mime.includes('document') ||
    mime.includes('spreadsheet') ||
    mime.includes('presentation') ||
    DOC_EXTENSIONS.has(ext)
  ) {
    const sub = ext ? ext.toUpperCase() : mime === 'application/pdf' ? 'PDF' : 'DOC'
    return {
      category: 'document',
      label: `Document (${sub})`,
      colorClass: 'text-blue-400 bg-blue-400/10',
    }
  }

  if (CODE_EXTENSIONS.has(ext) || mime === 'application/json') {
    return {
      category: 'code',
      label: `Code${ext ? ` (${ext.toUpperCase()})` : ''}`,
      colorClass: 'text-cyan-400 bg-cyan-400/10',
    }
  }

  return {
    category: 'other',
    label: ext ? `${ext.toUpperCase()} File` : mime || 'File',
    colorClass: 'text-gray-400 bg-gray-400/10',
  }
}

/**
 * Validate incoming files against session limits and merge with existing files.
 *
 * Rules:
 * - Maximum 20 files per session
 * - Maximum 100 MB individual file size
 * - Maximum 100 MB combined file size
 * - Deduplicates identical files (same name and size)
 *
 * @param {File[]} existingFiles
 * @param {FileList|File[]} incomingFiles
 * @returns {{ nextFiles: File[], errors: string[] }}
 */
export function validateAndMergeFiles(existingFiles, incomingFiles) {
  const incoming = Array.from(incomingFiles || [])
  if (incoming.length === 0) {
    return { nextFiles: existingFiles, errors: [] }
  }

  const nextFiles = [...existingFiles]
  const errors = []
  const seen = new Set(existingFiles.map((f) => `${f.name}::${f.size}`))
  let currentTotalSize = existingFiles.reduce((sum, f) => sum + (f.size || 0), 0)

  let skippedDuplicates = 0
  let skippedForCount = 0

  for (const file of incoming) {
    const key = `${file.name}::${file.size}`

    if (seen.has(key)) {
      skippedDuplicates += 1
      continue
    }

    if (file.size > MAX_FILE_SIZE) {
      errors.push(
        `"${file.name}" (${formatFileSize(file.size)}) exceeds the 100 MB individual file size limit.`
      )
      continue
    }

    if (nextFiles.length >= MAX_FILES) {
      skippedForCount += 1
      continue
    }

    if (currentTotalSize + file.size > MAX_TOTAL_SIZE) {
      errors.push(
        `"${file.name}" (${formatFileSize(file.size)}) exceeds the 100 MB combined session limit.`
      )
      continue
    }

    seen.add(key)
    nextFiles.push(file)
    currentTotalSize += file.size
  }

  if (skippedForCount > 0) {
    errors.push(
      `Maximum ${MAX_FILES} files allowed per session. ${skippedForCount} file${skippedForCount > 1 ? 's were' : ' was'} not added.`
    )
  }

  if (skippedDuplicates > 0) {
    errors.push(
      `${skippedDuplicates} duplicate file${skippedDuplicates > 1 ? 's were' : ' was'} already selected and skipped.`
    )
  }

  return { nextFiles, errors }
}

