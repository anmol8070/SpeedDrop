import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  MAX_FILES,
  MAX_FILE_SIZE,
  MAX_TOTAL_SIZE,
  formatFileSize,
  getFileTypeInfo,
  validateAndMergeFiles,
} from './fileValidation.js'

const MB = 1024 * 1024

function mockFile(name, size, type = '') {
  return { name, size, type }
}

describe('formatFileSize', () => {
  it('formats bytes, KB, MB, and GB cleanly', () => {
    assert.equal(formatFileSize(0), '0 B')
    assert.equal(formatFileSize(512), '512 B')
    assert.equal(formatFileSize(1536), '1.5 KB')
    assert.equal(formatFileSize(5 * MB), '5.0 MB')
    assert.equal(formatFileSize(1.5 * 1024 * MB), '1.50 GB')
  })
})

describe('getFileTypeInfo', () => {
  it('detects image, video, audio, document, archive, code, and other files', () => {
    assert.equal(getFileTypeInfo(mockFile('photo.png', 100, 'image/png')).category, 'image')
    assert.equal(getFileTypeInfo(mockFile('clip.mp4', 100, 'video/mp4')).category, 'video')
    assert.equal(getFileTypeInfo(mockFile('song.mp3', 100, 'audio/mpeg')).category, 'audio')
    assert.equal(getFileTypeInfo(mockFile('report.pdf', 100, 'application/pdf')).category, 'document')
    assert.equal(getFileTypeInfo(mockFile('bundle.zip', 100, 'application/zip')).category, 'archive')
    assert.equal(getFileTypeInfo(mockFile('app.jsx', 100, '')).category, 'code')
    assert.equal(getFileTypeInfo(mockFile('data.bin', 100, '')).category, 'other')
  })
})

describe('validateAndMergeFiles', () => {
  it('accepts multiple valid files across different types', () => {
    const incoming = [
      mockFile('a.jpg', 2 * MB, 'image/jpeg'),
      mockFile('b.mp4', 10 * MB, 'video/mp4'),
      mockFile('c.pdf', 1 * MB, 'application/pdf'),
    ]
    const { nextFiles, errors } = validateAndMergeFiles([], incoming)
    assert.equal(nextFiles.length, 3)
    assert.equal(errors.length, 0)
  })

  it('rejects an individual file larger than 100 MB', () => {
    const oversized = mockFile('huge.mov', MAX_FILE_SIZE + 1, 'video/quicktime')
    const valid = mockFile('small.txt', 1024, 'text/plain')
    const { nextFiles, errors } = validateAndMergeFiles([], [oversized, valid])

    assert.equal(nextFiles.length, 1)
    assert.equal(nextFiles[0].name, 'small.txt')
    assert.equal(errors.length, 1)
    assert.match(errors[0], /exceeds the 100 MB individual file size limit/i)
  })

  it('rejects files that push combined size over 100 MB', () => {
    const existing = [mockFile('part1.zip', 60 * MB, 'application/zip')]
    const incoming = [
      mockFile('part2.zip', 35 * MB, 'application/zip'), // 95 MB total -> ok
      mockFile('part3.zip', 10 * MB, 'application/zip'), // 105 MB total -> rejected
    ]
    const { nextFiles, errors } = validateAndMergeFiles(existing, incoming)

    assert.equal(nextFiles.length, 2)
    assert.equal(errors.length, 1)
    assert.match(errors[0], /100 MB combined session limit/i)
  })

  it('allows exact 100 MB boundary for single and combined files', () => {
    const exact = mockFile('exact100.iso', MAX_TOTAL_SIZE, 'application/octet-stream')
    const { nextFiles, errors } = validateAndMergeFiles([], [exact])
    assert.equal(nextFiles.length, 1)
    assert.equal(errors.length, 0)
  })

  it('enforces maximum 20 files per session', () => {
    const existing = Array.from({ length: 18 }, (_, i) =>
      mockFile(`file-${i}.txt`, 1024, 'text/plain')
    )
    const incoming = Array.from({ length: 5 }, (_, i) =>
      mockFile(`extra-${i}.txt`, 1024, 'text/plain')
    )
    const { nextFiles, errors } = validateAndMergeFiles(existing, incoming)

    assert.equal(nextFiles.length, MAX_FILES)
    assert.equal(errors.length, 1)
    assert.match(errors[0], /Maximum 20 files allowed/i)
  })

  it('skips duplicate files and reports a clear notice', () => {
    const existing = [mockFile('dup.png', 2048, 'image/png')]
    const incoming = [
      mockFile('dup.png', 2048, 'image/png'),
      mockFile('new.png', 2048, 'image/png'),
    ]
    const { nextFiles, errors } = validateAndMergeFiles(existing, incoming)

    assert.equal(nextFiles.length, 2)
    assert.equal(errors.length, 1)
    assert.match(errors[0], /duplicate/i)
  })
})

