import { useState, useRef, useCallback, useEffect } from 'react'
import {
  Upload, ArrowLeft, Zap, Shield, AlertCircle, X, Plus, Loader2,
} from 'lucide-react'
import Button from './ui/Button.jsx'
import GlassCard from './ui/GlassCard.jsx'
import DropZone from './send/DropZone.jsx'
import FileSummaryBar from './send/FileSummaryBar.jsx'
import FileListItem from './send/FileListItem.jsx'
import OtpDisplayCard from './send/OtpDisplayCard.jsx'
import { createSocket } from '../utils/socket.js'
import { apiUrl } from '../utils/config.js'
import { useWebRTC } from '../hooks/useWebRTC.js'
import { useFileTransfer } from '../hooks/useFileTransfer.js'
import {
  MAX_FILES,
  validateAndMergeFiles,
} from '../utils/fileValidation.js'

export default function SendPanel({ onBack }) {
  const [files, setFiles] = useState([])
  const [dragging, setDragging] = useState(false)
  const [errors, setErrors] = useState([])
  const [loading, setLoading] = useState(false)
  const [session, setSession] = useState(null)
  const [socket, setSocket] = useState(null)
  const [connectionStatus, setConnectionStatus] = useState('waiting')
  const [secondStatus, setSecondStatus] = useState('idle')
  const [statusMessage, setStatusMessage] = useState('')
  const inputRef = useRef(null)

  // Connect Socket.IO when a session is active
  useEffect(() => {
    if (!session?.otp || !session?.senderToken) return undefined

    const s = createSocket()
    setSocket(s)

    s.on('connect', () => {
      s.emit('sender:join', {
        otp: session.otp,
        senderToken: session.senderToken,
      })
    })

    s.on('session:receiver-requested', ({ status, slot }) => {
      if (slot === 2) {
        setSecondStatus('pending')
        return
      }
      setConnectionStatus(status || 'pending_approval')
      setStatusMessage('')
    })

    s.on('session:status', ({ status, message, slot }) => {
      if (slot === 2) {
        if (status === 'connected') setSecondStatus('approved')
        else if (status === 'rejected' || status === 'waiting') setSecondStatus('idle')
        return
      }
      if (status) setConnectionStatus(status)
      if (message) setStatusMessage(message)
    })

    s.on('session:peer-left', ({ slot }) => {
      if (slot === 2) setSecondStatus('idle')
    })

    s.on('session:expired', ({ message }) => {
      setErrors([message || 'This sharing session has expired.'])
      setSession(null)
      setConnectionStatus('waiting')
    })

    s.on('session:error', ({ error }) => {
      if (error) setErrors([error])
    })

    return () => {
      s.disconnect()
      setSocket(null)
    }
  }, [session?.otp, session?.senderToken])

  // WebRTC PeerConnection + DataChannel (only active once sender approves receiver)
  const {
    rtcState,
    connectionPath,
    dataChannelState,
    dataChannel,
    rtcError,
    reconnect,
    cleanup: cleanupWebRTC,
  } = useWebRTC({
    role: 'sender',
    socket,
    otp: session?.otp,
    token: session?.senderToken,
    slot: 1,
    enabled: Boolean(session && socket && connectionStatus === 'connected'),
  })

  const {
    rtcState: secondRtcState,
    connectionPath: secondConnectionPath,
    dataChannelState: secondDataChannelState,
    dataChannel: secondDataChannel,
    rtcError: secondRtcError,
    reconnect: reconnectSecond,
  } = useWebRTC({
    role: 'sender',
    socket,
    otp: session?.otp,
    token: session?.senderToken,
    slot: 2,
    enabled: Boolean(session && socket && secondStatus === 'approved'),
  })

  const {
    transferState,
    transferError,
    fileItems,
    overall,
    startTransfer,
    cancelTransfer,
  } = useFileTransfer({
    role: 'sender',
    dataChannel,
    dataChannelState: dataChannelState === 'open' || secondDataChannelState === 'open'
      ? 'open'
      : dataChannelState,
    extraChannels: secondDataChannel ? [secondDataChannel] : undefined,
    files,
  })

  const handleFilesSelected = useCallback(
    (incoming) => {
      const { nextFiles, errors: validationErrors } = validateAndMergeFiles(
        files,
        incoming
      )
      setFiles(nextFiles)
      setErrors(validationErrors)
    },
    [files]
  )

  const onDragOver = (e) => {
    e.preventDefault()
    setDragging(true)
  }

  const onDragLeave = (e) => {
    e.preventDefault()
    setDragging(false)
  }

  const onDrop = (e) => {
    e.preventDefault()
    setDragging(false)
    if (e.dataTransfer?.files?.length) {
      handleFilesSelected(e.dataTransfer.files)
    }
  }

  const removeFile = (index) => {
    setFiles((prev) => prev.filter((_, i) => i !== index))
    setErrors([])
  }

  const clearAll = () => {
    cleanupWebRTC()
    if (socket && session) {
      socket.emit('session:cancel', {
        otp: session.otp,
        senderToken: session.senderToken,
      })
      socket.disconnect()
      setSocket(null)
    }
    setFiles([])
    setErrors([])
    setSession(null)
    setConnectionStatus('waiting')
    setSecondStatus('idle')
    setStatusMessage('')
    if (inputRef.current) {
      inputRef.current.value = ''
    }
  }

  const handleCreateSession = async () => {
    if (files.length === 0 || loading) return

    setLoading(true)
    setErrors([])

    try {
      const metadata = files.map((file) => ({
        name: file.name,
        size: file.size,
        type: file.type || 'application/octet-stream',
      }))

      const response = await fetch(apiUrl('/api/session/create'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ files: metadata }),
      })

      const data = await response.json().catch(() => null)

      if (!response.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to create sharing session.')
      }

      setConnectionStatus(data.session.status || 'waiting')
      setStatusMessage('')
      setSession(data.session)
    } catch (err) {
      setErrors([err.message || 'Unable to reach server. Please try again.'])
    } finally {
      setLoading(false)
    }
  }

  const handleDecision = (decision, slot = 1) => {
    if (!socket || !session) return
    socket.emit('sender:decision', {
      otp: session.otp,
      senderToken: session.senderToken,
      decision,
      slot,
    })
    if (slot === 2 && decision === 'reject') setSecondStatus('idle')
  }

  const totalSize = files.reduce((sum, f) => sum + f.size, 0)
  const hasFiles = files.length > 0
  const atFileLimit = files.length >= MAX_FILES

  return (
    <section className="relative min-h-screen px-4 pt-28 pb-16 sm:px-6 lg:px-8">
      {/* Background blobs */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="animate-float absolute left-0 top-32 h-72 w-72 rounded-full bg-blue-600/10 blur-3xl" />
        <div className="animate-float-slow absolute right-0 bottom-16 h-64 w-64 rounded-full bg-indigo-600/10 blur-3xl" />
      </div>

      <div className="relative z-10 mx-auto max-w-2xl animate-scale-in">
        {/* Back button */}
        <button
          type="button"
          onClick={() => {
            clearAll()
            onBack()
          }}
          className="btn-ghost mb-8 flex items-center gap-2"
        >
          <ArrowLeft className="h-4 w-4" />
          Back
        </button>

        {/* Header */}
        <div className="mb-8">
          <div className="mb-3 flex items-center gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-blue-500/15">
              <Upload className="h-6 w-6 text-blue-400" />
            </div>
            <div>
              <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">
                Send <span className="text-gradient">Files</span>
              </h1>
              <p className="text-sm text-gray-400">
                {session
                  ? 'Your temporary session is ready. Approve the receiver to connect via WebRTC.'
                  : 'Select up to 20 files (100 MB max total) to share them with one or two people.'}
              </p>
            </div>
          </div>
        </div>

        {/* OTP Display View */}
        {session ? (
          <>
          <input
            ref={inputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) handleFilesSelected(e.target.files)
              e.target.value = ''
            }}
          />
          {errors.length > 0 && (
            <div
              role="alert"
              className="mb-5 rounded-xl border border-red-500/25 bg-red-500/10 p-4 text-sm text-red-300"
            >
              <ul className="space-y-1">
                {errors.map((err, idx) => (
                  <li key={idx}>{err}</li>
                ))}
              </ul>
            </div>
          )}
          <OtpDisplayCard
            session={session}
            connectionStatus={connectionStatus}
            statusMessage={statusMessage}
            rtcState={rtcState}
            connectionPath={connectionPath}
            dataChannelState={dataChannelState}
            rtcError={rtcError}
            transferState={transferState}
            transferError={transferError}
            fileItems={fileItems}
            overall={overall}
            onStartTransfer={startTransfer}
            onCancelTransfer={cancelTransfer}
            onReconnect={reconnect}
            onApprove={(slot) => handleDecision('approve', slot)}
            onReject={(slot) => handleDecision('reject', slot)}
            onReset={clearAll}
            secondStatus={secondStatus}
            secondRtcState={secondRtcState}
            secondConnectionPath={secondConnectionPath}
            secondDataChannelState={secondDataChannelState}
            secondRtcError={secondRtcError}
            onSecondReconnect={reconnectSecond}
            onAddFiles={() => inputRef.current?.click()}
            canAddFiles={Boolean(session) && !atFileLimit && transferState !== 'transferring'}
          />
          </>
        ) : (
          <>
            {/* Drop Zone */}
            <DropZone
              inputRef={inputRef}
              dragging={dragging}
              hasFiles={hasFiles}
              disabled={loading}
              onDragOver={onDragOver}
              onDragLeave={onDragLeave}
              onDrop={onDrop}
              onFilesSelected={handleFilesSelected}
            />

            {/* Validation / API Errors */}
            {errors.length > 0 && (
              <div
                role="alert"
                className="mb-5 rounded-xl border border-red-500/25 bg-red-500/10 p-4 text-sm text-red-300"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                    <ul className="space-y-1">
                      {errors.map((err, idx) => (
                        <li key={idx}>{err}</li>
                      ))}
                    </ul>
                  </div>
                  <button
                    type="button"
                    onClick={() => setErrors([])}
                    className="rounded-lg p-1 text-red-400/80 transition-colors hover:bg-red-500/15 hover:text-red-300"
                    aria-label="Dismiss validation errors"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}

            {/* Selected Files List */}
            {hasFiles && (
              <GlassCard className="mb-6 p-4 sm:p-5">
                <FileSummaryBar
                  fileCount={files.length}
                  totalSize={totalSize}
                  onClearAll={clearAll}
                />

                <ul className="max-h-64 space-y-2 overflow-y-auto pr-1">
                  {files.map((file, idx) => (
                    <FileListItem
                      key={`${file.name}-${file.size}-${idx}`}
                      file={file}
                      onRemove={() => removeFile(idx)}
                    />
                  ))}
                </ul>

                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  disabled={atFileLimit || loading}
                  className={`btn-ghost mt-3 w-full justify-center rounded-xl border border-dashed
                              border-white/10 py-2.5 text-xs ${
                                atFileLimit || loading ? 'cursor-not-allowed opacity-50' : ''
                              }`}
                >
                  <Plus className="h-3.5 w-3.5" />
                  {atFileLimit
                    ? `Maximum ${MAX_FILES} files reached`
                    : 'Add more files'}
                </button>
              </GlassCard>
            )}

            {/* Primary Action Button */}
            <Button
              variant="primary"
              className="w-full justify-center py-4 text-base"
              disabled={!hasFiles || loading}
              onClick={handleCreateSession}
            >
              {loading ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin" />
                  Preparing your files…
                </>
              ) : (
                <>
                  <Zap className="h-5 w-5" />
                  {hasFiles ? 'Share these files' : 'Select files to continue'}
                </>
              )}
            </Button>

            {/* Info note */}
            <div className="mt-5 flex items-start gap-2 rounded-xl border border-white/5
                            bg-white/[0.03] px-4 py-3 text-xs text-gray-500">
              <Shield className="mt-0.5 h-3.5 w-3.5 shrink-0 text-green-400" />
              <span>
                Only file metadata is used to create your 30-minute session. Your actual files
                stay in your browser and are never stored on the server.
              </span>
            </div>
          </>
        )}
      </div>
    </section>
  )
}
