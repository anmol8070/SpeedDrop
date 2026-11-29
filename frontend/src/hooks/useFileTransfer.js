import { useCallback, useEffect, useRef, useState } from 'react'
import {
  CHUNK_SIZE,
  HIGH_WATER_MARK,
  LOW_WATER_MARK,
  READ_AHEAD,
  saveFileToDisk,
  triggerBlobDownload,
  validateIncomingFileMeta,
} from '../utils/fileTransferProtocol.js'
import { MAX_FILES, MAX_TOTAL_SIZE } from '../utils/fileValidation.js'

const NO_EXTRA_CHANNELS = []

/**
 * Wait until DataChannel bufferedAmount drops below LOW_WATER_MARK,
 * or abort immediately if channel closes or transfer is cancelled.
 */
function waitForBufferDrain(channel, isAborted) {
  return new Promise((resolve, reject) => {
    if (isAborted()) {
      reject(new Error('TRANSFER_CANCELLED'))
      return
    }
    if (channel.readyState !== 'open') {
      reject(new Error('DataChannel closed during transfer.'))
      return
    }
    if (channel.bufferedAmount <= HIGH_WATER_MARK) {
      resolve()
      return
    }

    const cleanup = () => {
      channel.removeEventListener('bufferedamountlow', onLow)
      channel.removeEventListener('close', onClose)
      clearInterval(abortPoll)
    }

    const onLow = () => {
      cleanup()
      resolve()
    }

    const onClose = () => {
      cleanup()
      reject(new Error('Connection closed while transferring.'))
    }

    const abortPoll = setInterval(() => {
      if (isAborted()) {
        cleanup()
        reject(new Error('TRANSFER_CANCELLED'))
        return
      }
      if (channel.bufferedAmount <= LOW_WATER_MARK) {
        cleanup()
        resolve()
      }
    }, 50)

    channel.addEventListener('bufferedamountlow', onLow)
    channel.addEventListener('close', onClose)
  })
}

export function useFileTransfer({
  role,
  dataChannel,
  dataChannelState,
  files = [],
  extraChannels = NO_EXTRA_CHANNELS,
}) {
  const [transferState, setTransferState] = useState('idle') // 'idle' | 'transferring' | 'completed' | 'cancelled' | 'error'
  const [transferError, setTransferError] = useState('')
  const [fileItems, setFileItems] = useState([])
  const [downloadStates, setDownloadStates] = useState({}) // { [index]: { status: 'idle'|'downloading'|'downloaded'|'error', error?: string } }
  const [overall, setOverall] = useState({
    transferredBytes: 0,
    totalBytes: 0,
    percent: 0,
    speedBps: 0,
  })

  const abortRef = useRef(false)
  const blobUrlsRef = useRef([])
  const completedKeysRef = useRef(new Set())
  const transferStateRef = useRef(transferState)
  const fileItemsRef = useRef(fileItems)
  transferStateRef.current = transferState
  fileItemsRef.current = fileItems

  // Receiver state refs (avoid unnecessary copies/re-renders during 64 KB chunks)
  const rxStateRef = useRef({
    activeFile: null, // { index, name, size, type, receivedBytes, chunks }
    receivedCount: 0,
    totalReceivedBytes: 0,
    expectedTotalBytes: 0,
    startedAt: 0,
    lastUiUpdate: 0,
  })

  const revokeAllBlobs = useCallback(() => {
    for (const url of blobUrlsRef.current) {
      try {
        URL.revokeObjectURL(url)
      } catch {
        // ignore
      }
    }
    blobUrlsRef.current = []
  }, [])

  useEffect(() => () => revokeAllBlobs(), [revokeAllBlobs])

  // Keep completed rows when the transfer finishes or when more files are added.
  // Re-running this on transferState used to wipe a finished transfer back to 0%.
  useEffect(() => {
    if (role !== 'sender') return
    if (transferStateRef.current === 'transferring') return

    if (files.length === 0) {
      completedKeysRef.current = new Set()
      setFileItems([])
      setOverall({ transferredBytes: 0, totalBytes: 0, percent: 0, speedBps: 0 })
      return
    }

    const prev = fileItemsRef.current
    const next = files.map((f, index) => {
      const key = `${index}:${f.name}:${f.size}`
      const existing = prev.find(
        (item) => item.index === index && item.name === f.name && item.size === f.size
      )
      if (existing?.status === 'completed' || completedKeysRef.current.has(key)) {
        completedKeysRef.current.add(key)
        return {
          index,
          name: f.name,
          size: f.size,
          type: f.type || 'application/octet-stream',
          transferredBytes: f.size,
          percent: 100,
          status: 'completed',
        }
      }
      return {
        index,
        name: f.name,
        size: f.size,
        type: f.type || 'application/octet-stream',
        transferredBytes: 0,
        percent: 0,
        status: 'pending',
      }
    })

    const totalBytes = next.reduce((sum, item) => sum + item.size, 0)
    const transferredBytes = next.reduce(
      (sum, item) => sum + (item.status === 'completed' ? item.size : 0),
      0
    )
    const percent = totalBytes === 0 ? 0 : Math.round((transferredBytes / totalBytes) * 100)
    setFileItems(next)
    setOverall({ transferredBytes, totalBytes, percent, speedBps: 0 })
    if (next.some((item) => item.status === 'pending') && transferStateRef.current === 'completed') {
      setTransferState('idle')
    }
  }, [role, files])

  // Initialize receiver file preview list before transfer starts
  useEffect(() => {
    if (role !== 'receiver') return
    if (transferState !== 'idle') return

    const totalBytes = files.reduce((sum, f) => sum + f.size, 0)
    setFileItems(
      files.map((f, index) => ({
        index,
        name: f.name,
        size: f.size,
        type: f.type || 'application/octet-stream',
        transferredBytes: 0,
        percent: 0,
        status: 'pending',
        blob: null,
        blobUrl: null,
      }))
    )
    setOverall({
      transferredBytes: 0,
      totalBytes,
      percent: 0,
      speedBps: 0,
    })
    rxStateRef.current.expectedTotalBytes = totalBytes
  }, [role, files, transferState])

  // Handle unexpected DataChannel closure mid-transfer
  useEffect(() => {
    if (transferState === 'transferring' && dataChannelState !== 'open') {
      abortRef.current = true
      setTransferState('error')
      setTransferError('Connection interrupted during file transfer.')
    }
  }, [dataChannelState, transferState])

  // ── Sender: Start 64 KB chunked transfer with backpressure ──────────────────
  const startTransfer = useCallback(async () => {
    if (role !== 'sender') return
    const channels = [dataChannel, ...extraChannels].filter(
      (channel) => channel && channel.readyState === 'open'
    )
    if (channels.length === 0) {
      setTransferError('WebRTC DataChannel is not open yet.')
      setTransferState('error')
      return
    }
    if (files.length === 0 || files.length > MAX_FILES) {
      setTransferError(`Invalid file count (1–${MAX_FILES} files allowed).`)
      setTransferState('error')
      return
    }

    const totalBytes = files.reduce((sum, f) => sum + f.size, 0)
    if (totalBytes > MAX_TOTAL_SIZE) {
      setTransferError('Combined file size exceeds 100 MB limit.')
      setTransferState('error')
      return
    }

    const pendingIndexes = []
    files.forEach((file, index) => {
      const key = `${index}:${file.name}:${file.size}`
      if (!completedKeysRef.current.has(key)) pendingIndexes.push(index)
    })
    if (pendingIndexes.length === 0) {
      setTransferState('completed')
      setOverall((prev) => ({
        ...prev,
        transferredBytes: totalBytes,
        totalBytes,
        percent: 100,
        speedBps: 0,
      }))
      return
    }

    abortRef.current = false
    setTransferError('')
    setTransferState('transferring')
    for (const channel of channels) {
      channel.bufferedAmountLowThreshold = LOW_WATER_MARK
    }

    const startedAt = performance.now()
    let overallTransferred = files.reduce((sum, file, index) => {
      const key = `${index}:${file.name}:${file.size}`
      return sum + (completedKeysRef.current.has(key) ? file.size : 0)
    }, 0)
    let lastUiUpdate = 0

    setFileItems((prev) =>
      prev.map((item) =>
        pendingIndexes.includes(item.index)
          ? { ...item, transferredBytes: 0, percent: 0, status: 'pending' }
          : item
      )
    )

    const sendAll = (payload) => {
      for (const channel of channels) {
        if (channel.readyState !== 'open') {
          throw new Error('DataChannel closed during transfer.')
        }
        channel.send(payload)
      }
    }

    try {
      for (const i of pendingIndexes) {
        if (abortRef.current) throw new Error('TRANSFER_CANCELLED')
        const file = files[i]

        setFileItems((prev) =>
          prev.map((item) =>
            item.index === i ? { ...item, status: 'transferring' } : item
          )
        )

        // Send metadata before transferring file chunks
        sendAll(
          JSON.stringify({
            type: 'file-start',
            index: i,
            totalFiles: files.length,
            name: file.name,
            size: file.size,
            mimeType: file.type || 'application/octet-stream',
          })
        )

        let offset = 0
        while (offset < file.size) {
          if (abortRef.current) throw new Error('TRANSFER_CANCELLED')

          for (const channel of channels) {
            if (channel.bufferedAmount > HIGH_WATER_MARK) {
              await waitForBufferDrain(channel, () => abortRef.current)
            }
          }

          const readEnd = Math.min(offset + READ_AHEAD, file.size)
          const block = new Uint8Array(await file.slice(offset, readEnd).arrayBuffer())
          let local = 0
          while (local < block.byteLength) {
            if (abortRef.current) throw new Error('TRANSFER_CANCELLED')
            for (const channel of channels) {
              if (channel.bufferedAmount > HIGH_WATER_MARK) {
                await waitForBufferDrain(channel, () => abortRef.current)
              }
            }

            const chunkEnd = Math.min(local + CHUNK_SIZE, block.byteLength)
            const sent = chunkEnd - local
            sendAll(block.subarray(local, chunkEnd))
            local = chunkEnd
            offset += sent
            overallTransferred += sent

            const now = performance.now()
            if (now - lastUiUpdate >= 100 || offset === file.size) {
              lastUiUpdate = now
              const elapsedSec = Math.max(0.05, (now - startedAt) / 1000)
              const speedBps = overallTransferred / elapsedSec
              const filePercent = file.size === 0 ? 100 : Math.round((offset / file.size) * 100)
              const overallPercent =
                totalBytes === 0 ? 100 : Math.round((overallTransferred / totalBytes) * 100)

              setFileItems((prev) =>
                prev.map((item) =>
                  item.index === i
                    ? { ...item, transferredBytes: offset, percent: filePercent }
                    : item
                )
              )
              setOverall({
                transferredBytes: overallTransferred,
                totalBytes,
                percent: overallPercent,
                speedBps,
              })
            }
          }
        }

        // Handle 0-byte files cleanly
        if (file.size === 0) {
          setFileItems((prev) =>
            prev.map((item) =>
              item.index === i ? { ...item, transferredBytes: 0, percent: 100 } : item
            )
          )
        }

        sendAll(JSON.stringify({ type: 'file-end', index: i }))
        completedKeysRef.current.add(`${i}:${file.name}:${file.size}`)

        setFileItems((prev) =>
          prev.map((item) =>
            item.index === i
              ? { ...item, transferredBytes: file.size, percent: 100, status: 'completed' }
              : item
          )
        )
      }

      sendAll(JSON.stringify({ type: 'transfer-complete' }))
      setOverall((prev) => ({
        ...prev,
        transferredBytes: totalBytes,
        percent: 100,
      }))
      setTransferState('completed')
    } catch (err) {
      if (err?.message === 'TRANSFER_CANCELLED') {
        setTransferState('cancelled')
        setFileItems((prev) =>
          prev.map((item) =>
            item.status === 'transferring' || item.status === 'pending'
              ? { ...item, status: 'cancelled' }
              : item
          )
        )
      } else {
        setTransferState('error')
        setTransferError(err?.message || 'File transfer failed.')
        setFileItems((prev) =>
          prev.map((item) =>
            item.status === 'transferring' ? { ...item, status: 'error' } : item
          )
        )
      }
    }
  }, [role, dataChannel, extraChannels, files])

  // ── Sender: Cancel active transfer ──────────────────────────────────────────
  const cancelTransfer = useCallback(() => {
    abortRef.current = true
    const channels = [dataChannel, ...extraChannels].filter(
      (channel) => channel && channel.readyState === 'open'
    )
    for (const channel of channels) {
      try {
        channel.send(JSON.stringify({ type: 'transfer-cancelled' }))
      } catch {
        // ignore
      }
    }
    setTransferState('cancelled')
  }, [dataChannel, extraChannels])

  // ── Receiver: Listen for metadata & binary chunks ───────────────────────────
  useEffect(() => {
    if (role !== 'receiver' || !dataChannel) return undefined

    const handleMessage = (event) => {
      const rx = rxStateRef.current

      if (typeof event.data === 'string') {
        let msg
        try {
          msg = JSON.parse(event.data)
        } catch {
          return
        }

        if (msg.type === 'file-start') {
          const check = validateIncomingFileMeta(
            msg,
            rx.receivedCount,
            rx.totalReceivedBytes
          )
          if (!check.valid) {
            setTransferError(check.error)
            setTransferState('error')
            rx.activeFile = null
            return
          }

          if (rx.startedAt === 0) {
            rx.startedAt = performance.now()
          }

          // Capture this object by value. The state updater runs later, and a
          // fast localhost transfer can finish the file (and clear rx.activeFile)
          // before React applies this update.
          const started = {
            index: typeof msg.index === 'number' ? msg.index : rx.receivedCount,
            name: check.name,
            size: check.size,
            type: check.type,
            receivedBytes: 0,
            chunks: [],
          }
          rx.activeFile = started

          setTransferError('')
          setTransferState('transferring')
          setFileItems((prev) => {
            const exists = prev.some((item) => item.index === started.index)
            if (!exists) {
              return [
                ...prev,
                {
                  index: started.index,
                  name: started.name,
                  size: started.size,
                  type: started.type,
                  transferredBytes: 0,
                  percent: 0,
                  status: 'transferring',
                  blob: null,
                  blobUrl: null,
                },
              ]
            }
            return prev.map((item) =>
              item.index === started.index
                ? { ...item, name: started.name, size: started.size, type: started.type, status: 'transferring' }
                : item
            )
          })
          return
        }

        if (msg.type === 'file-end') {
          const active = rx.activeFile
          if (!active) return

          if (active.receivedBytes !== active.size) {
            active.chunks = []
            rx.activeFile = null
            setTransferError(
              `Size mismatch for "${active.name}" (expected ${active.size} B, got ${active.receivedBytes} B).`
            )
            setTransferState('error')
            setFileItems((prev) =>
              prev.map((item) =>
                item.index === active.index ? { ...item, status: 'error' } : item
              )
            )
            return
          }

          const blob = new Blob(active.chunks, { type: active.type })
          active.chunks = [] // Release chunk array references promptly
          const blobUrl = URL.createObjectURL(blob)
          blobUrlsRef.current.push(blobUrl)

          rx.receivedCount += 1
          rx.activeFile = null

          setFileItems((prev) =>
            prev.map((item) =>
              item.index === active.index
                ? {
                    ...item,
                    transferredBytes: active.size,
                    percent: 100,
                    status: 'completed',
                    blob,
                    blobUrl,
                  }
                : item
            )
          )
          return
        }

        if (msg.type === 'transfer-complete') {
          setOverall((prev) => ({
            ...prev,
            transferredBytes: rx.totalReceivedBytes,
            percent: 100,
          }))
          setTransferState('completed')
          return
        }

        if (msg.type === 'transfer-cancelled') {
          if (rx.activeFile) {
            rx.activeFile.chunks = []
            rx.activeFile = null
          }
          setTransferState('cancelled')
          setTransferError('The sender cancelled the file transfer.')
          setFileItems((prev) =>
            prev.map((item) =>
              item.status === 'transferring' || item.status === 'pending'
                ? { ...item, status: 'cancelled' }
                : item
            )
          )
        }
        return
      }

      // Binary chunk (ArrayBuffer)
      if (event.data instanceof ArrayBuffer) {
        const active = rx.activeFile
        if (!active) return

        const chunkLen = event.data.byteLength
        if (active.receivedBytes + chunkLen > active.size) {
          active.chunks = []
          rx.activeFile = null
          setTransferError(`Received data exceeds declared size for "${active.name}".`)
          setTransferState('error')
          return
        }

        active.chunks.push(event.data)
        active.receivedBytes += chunkLen
        rx.totalReceivedBytes += chunkLen

        const now = performance.now()
        if (now - rx.lastUiUpdate >= 100 || active.receivedBytes === active.size) {
          rx.lastUiUpdate = now
          const elapsedSec = Math.max(0.05, (now - rx.startedAt) / 1000)
          const speedBps = rx.totalReceivedBytes / elapsedSec
          const filePercent =
            active.size === 0 ? 100 : Math.round((active.receivedBytes / active.size) * 100)
          const totalExpected = rx.expectedTotalBytes || rx.totalReceivedBytes
          const overallPercent =
            totalExpected === 0
              ? 100
              : Math.min(100, Math.round((rx.totalReceivedBytes / totalExpected) * 100))

          setFileItems((prev) =>
            prev.map((item) =>
              item.index === active.index
                ? { ...item, transferredBytes: active.receivedBytes, percent: filePercent }
                : item
            )
          )
          setOverall({
            transferredBytes: rx.totalReceivedBytes,
            totalBytes: totalExpected,
            percent: overallPercent,
            speedBps,
          })
        }
      }
    }

    dataChannel.onmessage = handleMessage
    return () => {
      if (dataChannel.onmessage === handleMessage) {
        dataChannel.onmessage = null
      }
    }
  }, [role, dataChannel])

  const downloadFile = useCallback(async (item) => {
    if (!item || item.status !== 'completed' || !item.blob) {
      setDownloadStates((prev) => ({
        ...prev,
        [item?.index ?? -1]: {
          status: 'error',
          error: 'File is not ready for download yet.',
        },
      }))
      return false
    }

    setDownloadStates((prev) => ({
      ...prev,
      [item.index]: { status: 'downloading', error: '' },
    }))

    try {
      const result = await saveFileToDisk(item.blob, item.name)
      if (result.cancelled) {
        setDownloadStates((prev) => ({
          ...prev,
          [item.index]: { status: 'idle', error: '' },
        }))
        return false
      }

      setDownloadStates((prev) => ({
        ...prev,
        [item.index]: { status: 'downloaded', error: '' },
      }))
      return true
    } catch (err) {
      setDownloadStates((prev) => ({
        ...prev,
        [item.index]: {
          status: 'error',
          error: err?.message || `Failed to download "${item.name}".`,
        },
      }))
      return false
    }
  }, [])

  const downloadAll = useCallback(async () => {
    const ready = fileItems.filter((item) => item.status === 'completed' && item.blob)
    if (!ready.length) return false

    let savedAny = false
    for (let i = 0; i < ready.length; i += 1) {
      const item = ready[i]
      setDownloadStates((prev) => ({
        ...prev,
        [item.index]: { status: 'downloading', error: '' },
      }))
      try {
        triggerBlobDownload(item.blob, item.name)
        setDownloadStates((prev) => ({
          ...prev,
          [item.index]: { status: 'downloaded', error: '' },
        }))
        savedAny = true
        if (i < ready.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, 250))
        }
      } catch (err) {
        setDownloadStates((prev) => ({
          ...prev,
          [item.index]: {
            status: 'error',
            error: err?.message || `Failed to download "${item.name}".`,
          },
        }))
      }
    }
    return savedAny
  }, [fileItems])

  return {
    transferState,
    transferError,
    fileItems,
    downloadStates,
    overall,
    startTransfer,
    cancelTransfer,
    downloadFile,
    downloadAll,
  }
}

