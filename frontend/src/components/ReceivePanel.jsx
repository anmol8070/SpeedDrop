import { useEffect, useRef, useState } from 'react'
import {
  Download, ArrowLeft, AlertCircle, Info, Lock,
  Loader2, Clock, XCircle, Radio, RotateCcw,
} from 'lucide-react'
import Button from './ui/Button.jsx'
import GlassCard from './ui/GlassCard.jsx'
import Badge from './ui/Badge.jsx'
import WebRTCStatusBox from './ui/WebRTCStatusBox.jsx'
import TransferProgressList from './ui/TransferProgressList.jsx'
import FileListItem from './send/FileListItem.jsx'
import { createSocket } from '../utils/socket.js'
import { apiUrl } from '../utils/config.js'
import { useWebRTC } from '../hooks/useWebRTC.js'
import { useFileTransfer } from '../hooks/useFileTransfer.js'
import { formatFileSize } from '../utils/fileValidation.js'

export default function ReceivePanel({ onBack }) {
  const [otp, setOtp] = useState(Array(6).fill(''))
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [session, setSession] = useState(null)
  const [socket, setSocket] = useState(null)
  const [connectionStatus, setConnectionStatus] = useState('idle') // 'idle' | 'pending_approval' | 'connected' | 'rejected' | 'sender_disconnected' | 'cancelled' | 'expired'
  const [statusMessage, setStatusMessage] = useState('')
  const refs = useRef([])

  const filled = otp.filter(Boolean).length
  const isComplete = filled === 6

  // Connect Socket.IO after joining a session
  useEffect(() => {
    if (!session?.otp || !session?.receiverToken) return undefined

    const s = createSocket()
    setSocket(s)

    s.on('connect', () => {
      s.emit('receiver:join', {
        otp: session.otp,
        receiverToken: session.receiverToken,
      })
    })

    s.on('session:status', ({ status, message }) => {
      if (status) setConnectionStatus(status)
      if (message) setStatusMessage(message)
    })

    s.on('session:cancelled', ({ message }) => {
      setConnectionStatus('cancelled')
      setStatusMessage(message || 'The sender cancelled this session.')
    })

    s.on('session:expired', ({ message }) => {
      setConnectionStatus('expired')
      setStatusMessage(message || 'This sharing session has expired.')
    })

    s.on('session:error', ({ error: socketError }) => {
      if (socketError) setError(socketError)
    })

    return () => {
      s.disconnect()
      setSocket(null)
    }
  }, [session?.otp, session?.receiverToken])

  // WebRTC PeerConnection + DataChannel (only active once sender approves receiver)
  const {
    rtcState,
    connectionPath,
    dataChannelState,
    dataChannel,
    rtcError,
    cleanup: cleanupWebRTC,
  } = useWebRTC({
    role: 'receiver',
    socket,
    otp: session?.otp,
    token: session?.receiverToken,
    enabled: Boolean(session && socket && connectionStatus === 'connected'),
  })

  const {
    transferState,
    transferError,
    fileItems,
    downloadStates,
    overall,
    downloadFile,
    downloadAll,
  } = useFileTransfer({
    role: 'receiver',
    dataChannel,
    dataChannelState,
    files: session?.files || [],
  })

  function handleChange(e, idx) {
    const val = e.target.value.replace(/\D/g, '').slice(-1)
    const next = [...otp]
    next[idx] = val
    setOtp(next)
    setError('')
    if (val && idx < 5) refs.current[idx + 1]?.focus()
  }

  function handleKeyDown(e, idx) {
    if (e.key === 'Backspace') {
      if (otp[idx]) {
        const next = [...otp]
        next[idx] = ''
        setOtp(next)
      } else if (idx > 0) {
        refs.current[idx - 1]?.focus()
      }
    }
    if (e.key === 'ArrowLeft' && idx > 0) refs.current[idx - 1]?.focus()
    if (e.key === 'ArrowRight' && idx < 5) refs.current[idx + 1]?.focus()
  }

  function handlePaste(e) {
    e.preventDefault()
    const text = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6)
    if (!text) return
    const next = Array(6).fill('')
    text.split('').forEach((ch, i) => { next[i] = ch })
    setOtp(next)
    setError('')
    refs.current[Math.min(text.length, 5)]?.focus()
  }

  async function handleConnect() {
    if (!isComplete) {
      setError('Please enter all 6 digits so you can receive the files.')
      refs.current[otp.findIndex((d) => !d)]?.focus()
      return
    }

    setLoading(true)
    setError('')

    try {
      const code = otp.join('')
      const response = await fetch(apiUrl('/api/session/join'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ otp: code }),
      })

      const data = await response.json().catch(() => null)

      if (!response.ok || !data?.success) {
        throw new Error(data?.error || 'Unable to join session.')
      }

      setSession(data.session)
      setConnectionStatus(data.session.status || 'pending_approval')
      setStatusMessage('Waiting for the sender to approve your connection request.')
    } catch (err) {
      setError(err.message || 'Could not find those files. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  function handleReset() {
    cleanupWebRTC()
    if (socket) {
      socket.disconnect()
      setSocket(null)
    }
    setSession(null)
    setConnectionStatus('idle')
    setStatusMessage('')
    setError('')
    setOtp(Array(6).fill(''))
  }

  const isClosed =
    connectionStatus === 'rejected' ||
    connectionStatus === 'sender_disconnected' ||
    connectionStatus === 'cancelled' ||
    connectionStatus === 'expired'

  return (
    <section className="relative min-h-screen px-4 pt-28 pb-16 sm:px-6 lg:px-8">
      {/* Background blobs */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="animate-float absolute right-0 top-32 h-80 w-80 rounded-full bg-violet-600/10 blur-3xl" />
        <div className="animate-float-slow absolute left-0 bottom-16 h-64 w-64 rounded-full bg-purple-600/8 blur-3xl" />
        <div className="absolute inset-0 bg-grid opacity-30" />
      </div>

      <div className="relative z-10 mx-auto max-w-lg animate-scale-in">
        {/* Back button */}
        <button
          type="button"
          onClick={() => {
            handleReset()
            onBack()
          }}
          className="btn-ghost mb-8 flex items-center gap-2"
        >
          <ArrowLeft className="h-4 w-4" />
          Back
        </button>

        {/* Header */}
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-violet-500/15">
            <Download className="h-8 w-8 text-violet-400" strokeWidth={1.75} />
          </div>
          <h1 className="mb-2 text-3xl font-extrabold tracking-tight sm:text-4xl">
            Receive <span className="text-gradient">Files</span>
          </h1>
          <p className="text-sm text-gray-400 leading-relaxed">
            {session
              ? 'Session matched. Monitor your WebRTC peer-to-peer connection below.'
              : 'Enter the sender’s 6-digit code to receive their files.'}
          </p>
        </div>

        {/* Connected / Pending Approval View */}
        {session ? (
          <GlassCard glow className="p-6 sm:p-8 animate-scale-in">
            <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
              <Badge
                variant={
                  connectionStatus === 'connected'
                    ? 'green'
                    : isClosed
                    ? 'default'
                    : 'violet'
                }
              >
                <Radio
                  className={`h-3.5 w-3.5 ${
                    connectionStatus === 'pending_approval' ? 'animate-pulse text-violet-300' : ''
                  }`}
                />
                {connectionStatus === 'connected'
                  ? 'Approved · P2P Active'
                  : connectionStatus === 'pending_approval'
                  ? 'Awaiting Sender Approval'
                  : connectionStatus === 'rejected'
                  ? 'Request Declined'
                  : connectionStatus === 'cancelled'
                  ? 'Session Cancelled'
                  : connectionStatus === 'expired'
                  ? 'Session Expired'
                  : 'Sender Disconnected'}
              </Badge>

              <span className="text-xs font-mono text-gray-400">
                6-digit code: <strong className="text-white">{session.otp}</strong>
              </span>
            </div>

            {/* Pending Approval Banner */}
            {connectionStatus === 'pending_approval' && (
              <div className="mb-6 flex items-start gap-3 rounded-2xl border border-violet-500/30 bg-violet-500/10 p-4">
                <Clock className="mt-0.5 h-5 w-5 shrink-0 text-violet-300 animate-pulse" />
                <div>
                  <p className="text-sm font-semibold text-white">
                    Waiting for sender approval…
                  </p>
                  <p className="mt-0.5 text-xs text-gray-300">
                    The sender has been notified in real time. Once they approve, the WebRTC DataChannel will open.
                  </p>
                </div>
              </div>
            )}

            {/* WebRTC PeerConnection & DataChannel Status */}
            {connectionStatus === 'connected' && (
              <>
                <WebRTCStatusBox
                  rtcState={rtcState}
                  connectionPath={connectionPath}
                  dataChannelState={dataChannelState}
                  rtcError={rtcError}
                />
                <TransferProgressList
                  role="receiver"
                  dataChannelState={dataChannelState}
                  transferState={transferState}
                  transferError={transferError}
                  fileItems={fileItems}
                  downloadStates={downloadStates}
                  overall={overall}
                  onDownloadFile={downloadFile}
                  onDownloadAll={downloadAll}
                />
              </>
            )}

            {/* Closed / Rejected / Expired Banner */}
            {isClosed && (
              <div className="mb-6 flex items-start gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4">
                <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
                <div>
                  <p className="text-sm font-semibold text-red-300">
                    {connectionStatus === 'rejected'
                      ? 'Connection Request Rejected'
                      : connectionStatus === 'cancelled'
                      ? 'Session Cancelled by Sender'
                      : connectionStatus === 'expired'
                      ? 'Session Expired'
                      : 'Sender Disconnected'}
                  </p>
                  <p className="mt-0.5 text-xs text-gray-300">
                    {statusMessage || 'Ask the sender to share the files again.'}
                  </p>
                </div>
              </div>
            )}

            {/* Incoming File Metadata Preview (shown before WebRTC transfer starts) */}
            {connectionStatus !== 'connected' && (
              <div className="mb-6">
                <div className="mb-3 flex items-center justify-between text-xs text-gray-400">
                  <span className="font-semibold uppercase tracking-wider text-gray-300">
                    Incoming Files ({session.fileCount})
                  </span>
                  <span>{formatFileSize(session.totalSize)} total</span>
                </div>

                <ul className="max-h-56 space-y-2 overflow-y-auto pr-1">
                  {session.files.map((file, idx) => (
                    <FileListItem key={`${file.name}-${idx}`} file={file} />
                  ))}
                </ul>
              </div>
            )}

            <Button
              variant="secondary"
              className="w-full justify-center"
              onClick={handleReset}
            >
              <RotateCcw className="h-4 w-4" />
              {isClosed ? 'Receive other files' : 'Leave Session'}
            </Button>
          </GlassCard>
        ) : (
          <>
            {/* OTP Card */}
            <GlassCard className="mb-6 p-7 sm:p-9">
              <p className="mb-6 text-center text-sm font-medium text-gray-400">
                Enter the 6-digit code to receive files
              </p>

              {/* OTP Inputs */}
              <div
                className="flex items-center justify-center gap-2 sm:gap-3"
                onPaste={handlePaste}
              >
                {otp.map((digit, idx) => (
                  <input
                    key={idx}
                    ref={(el) => (refs.current[idx] = el)}
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={1}
                    value={digit}
                    placeholder="·"
                    disabled={loading}
                    onChange={(e) => handleChange(e, idx)}
                    onKeyDown={(e) => handleKeyDown(e, idx)}
                    className="otp-input"
                    autoFocus={idx === 0}
                    aria-label={`Digit ${idx + 1}`}
                  />
                ))}
              </div>

              {/* Progress dots */}
              <div className="mt-5 flex justify-center gap-1.5">
                {otp.map((d, i) => (
                  <div
                    key={i}
                    className={`h-1 rounded-full transition-all duration-300
                                ${d
                                  ? 'w-5 bg-gradient-to-r from-indigo-500 to-violet-500'
                                  : 'w-1.5 bg-white/15'
                                }`}
                  />
                ))}
              </div>

              {/* Character counter */}
              <p className="mt-3 text-center text-xs text-gray-600">
                {filled}/6 digits entered
              </p>

              {/* Error */}
              {error && (
                <div
                  role="alert"
                  className="mt-4 flex items-center gap-2 rounded-xl border border-red-500/25
                             bg-red-500/10 px-4 py-3 text-sm text-red-300"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
                  <span>{error}</span>
                </div>
              )}
            </GlassCard>

            {/* Connect button */}
            <Button
              variant="primary"
              className="w-full justify-center py-4 text-base"
              style={{
                background: isComplete && !loading
                  ? 'linear-gradient(135deg, #7c3aed, #9333ea)'
                  : undefined,
              }}
              disabled={!isComplete || loading}
              onClick={handleConnect}
            >
              {loading ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin" />
                  Finding the files…
                </>
              ) : (
                <>
                  <Download className="h-5 w-5" />
                  {isComplete ? 'Connect to Sender' : `Enter ${6 - filled} more digit${6 - filled !== 1 ? 's' : ''}`}
                </>
              )}
            </Button>

            {/* Tip / paste hint */}
            <div className="mt-4 flex items-center justify-center gap-2 text-xs text-gray-600">
              <Info className="h-3.5 w-3.5" />
              You can paste the 6-digit code with Ctrl+V / ⌘V
            </div>

            {/* Security notice */}
            <div className="mt-6 flex items-start gap-2 rounded-xl border border-white/5
                            bg-white/[0.03] px-4 py-3 text-xs text-gray-500">
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-violet-400" />
              <span>
                The 6-digit code expires after 5 minutes. Only receive files from people you trust.
                SpeedDrop never stores your files or monitors transfers.
              </span>
            </div>
          </>
        )}
      </div>
    </section>
  )
}
