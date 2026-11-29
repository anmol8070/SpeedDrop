import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  CHUNK_SIZE,
  HIGH_WATER_MARK,
  LOW_WATER_MARK,
  formatSpeed,
  sanitizeFilename,
  saveFileToDisk,
  validateIncomingFileMeta,
} from './fileTransferProtocol.js'
import { MAX_FILES, MAX_FILE_SIZE, MAX_TOTAL_SIZE } from './fileValidation.js'

const MB = 1024 * 1024

describe('fileTransferProtocol constants & formatting', () => {
  it('uses 64 KB chunk size and valid backpressure thresholds', () => {
    assert.equal(CHUNK_SIZE, 64 * 1024)
    assert.ok(HIGH_WATER_MARK >= 8 * MB)
    assert.ok(LOW_WATER_MARK < HIGH_WATER_MARK)
  })

  it('formats transfer speed cleanly', () => {
    assert.equal(formatSpeed(0), '0 B/s')
    assert.equal(formatSpeed(500), '500 B/s')
    assert.equal(formatSpeed(2048), '2.0 KB/s')
    assert.equal(formatSpeed(5 * MB), '5.00 MB/s')
  })
})

describe('validateIncomingFileMeta', () => {
  it('accepts filenames with spaces and special characters', () => {
    const res = validateIncomingFileMeta(
      {
        name: 'my report (final) #1 [v2] & notes!.pdf',
        size: 1024 * 500,
        mimeType: 'application/pdf',
      },
      0,
      0
    )
    assert.equal(res.valid, true)
    assert.equal(res.name, 'my report (final) #1 [v2] & notes!.pdf')
    assert.equal(res.size, 1024 * 500)
    assert.equal(res.type, 'application/pdf')
  })

  it('rejects files exceeding 100 MB individual size limit', () => {
    const res = validateIncomingFileMeta(
      { name: 'too-big.mov', size: MAX_FILE_SIZE + 1, mimeType: 'video/quicktime' },
      0,
      0
    )
    assert.equal(res.valid, false)
    assert.match(res.error, /100 MB individual/i)
  })

  it('rejects transfers exceeding 100 MB combined session limit', () => {
    const res = validateIncomingFileMeta(
      { name: 'part2.zip', size: 20 * MB, mimeType: 'application/zip' },
      1,
      MAX_TOTAL_SIZE - 10 * MB
    )
    assert.equal(res.valid, false)
    assert.match(res.error, /100 MB combined/i)
  })

  it('rejects transfers exceeding 20 files per session', () => {
    const res = validateIncomingFileMeta(
      { name: 'extra.txt', size: 100, mimeType: 'text/plain' },
      MAX_FILES,
      1000
    )
    assert.equal(res.valid, false)
    assert.match(res.error, /20 files/i)
  })
})

describe('saveFileToDisk individual downloads', () => {
  it('rejects with a clear error when blob data is missing or invalid', async () => {
    await assert.rejects(
      () => saveFileToDisk(null, 'broken-file.pdf'),
      /unavailable or corrupted/i
    )
  })

  it('preserves original filenames and extensions across multiple file types via showSaveFilePicker', async () => {
    const samples = [
      { name: 'vacation photo #1.png', type: 'image/png' },
      { name: 'demo clip (1080p).mp4', type: 'video/mp4' },
      { name: 'podcast-ep12.mp3', type: 'audio/mpeg' },
      { name: 'Q4 Report [Final].pdf', type: 'application/pdf' },
      { name: 'assets-bundle.zip', type: 'application/zip' },
    ]

    const savedNames = []
    globalThis.window = {
      showSaveFilePicker: async ({ suggestedName }) => {
        savedNames.push(suggestedName)
        return {
          createWritable: async () => new WritableStream(),
        }
      },
    }

    try {
      for (const sample of samples) {
        const blob = new Blob(['test-content'], { type: sample.type })
        const res = await saveFileToDisk(blob, sample.name)
        assert.equal(res.saved, true)
        assert.equal(res.cancelled, false)
      }
      assert.deepEqual(
        savedNames,
        samples.map((s) => s.name)
      )
    } finally {
      delete globalThis.window
    }
  })

  it('handles user-cancelled save picker cleanly without throwing', async () => {
    globalThis.window = {
      showSaveFilePicker: async () => {
        const err = new Error('User cancelled')
        err.name = 'AbortError'
        throw err
      },
    }

    try {
      const blob = new Blob(['data'], { type: 'text/plain' })
      const res = await saveFileToDisk(blob, 'notes.txt')
      assert.deepEqual(res, { saved: false, cancelled: true })
    } finally {
      delete globalThis.window
    }
  })
})

describe('sanitizeFilename', () => {
  it('strips path traversal, control chars, and reserved Windows names while preserving safe special chars', () => {
    assert.equal(sanitizeFilename('../../etc/passwd'), 'passwd')
    assert.equal(sanitizeFilename('C:\\Windows\\System32\\evil\x00.exe'), 'evil.exe')
    assert.equal(sanitizeFilename('CON.txt'), '_CON.txt')
    assert.equal(sanitizeFilename('...hidden'), 'hidden')
    assert.equal(sanitizeFilename(''), 'download')
    assert.equal(
      sanitizeFilename('my report (final) #1 [v2].pdf'),
      'my report (final) #1 [v2].pdf'
    )
  })
})

