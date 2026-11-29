import { useEffect, useState } from 'react'
import {
  Check, Copy, Clock, Shield, RotateCcw, Radio,
  UserCheck, UserX, CheckCircle2, Users,
} from 'lucide-react'
import GlassCard from '../ui/GlassCard.jsx'
import Button from '../ui/Button.jsx'
import Badge from '../ui/Badge.jsx'
import WebRTCStatusBox from '../ui/WebRTCStatusBox.jsx'
import TransferProgressList from '../ui/TransferProgressList.jsx'
import { formatFileSize } from '../../utils/fileValidation.js'

function formatCountdown(seconds) {
  const safe = Math.max(0, seconds)
  const mins = Math.floor(safe / 60)
  const secs = safe % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

const STATUS_META = {
  waiting: {
    label: 'Waiting for receiver',
    variant: 'indigo',
  },
  pending_approval: {
    label: 'Receiver requesting access',
    variant: 'violet',
  },
  connected: {
    label: 'Approved · P2P Active',
    variant: 'green',
  },
}

export default function OtpDisplayCard({
  session,
  connectionStatus = 'waiting',
  statusMessage = '',
  rtcState = 'idle',
  connectionPath = 'checking',
  dataChannelState = 'closed',
  rtcError = '',
  transferState = 'idle',
  transferError = '',
  fileItems = [],
  overall = { transferredBytes: 0, totalBytes: 0, percent: 0, speedBps: 0 },
  onStartTransfer,
  onCancelTransfer,
  onReconnect,
  onApprove,
  onReject,
  onReset,
  secondStatus = 'idle',
  secondRtcState = 'idle',
  secondConnectionPath = 'checking',
  secondDataChannelState = 'closed',
  secondRtcError = '',
  onSecondReconnect,
  onAddFiles,
  canAddFiles = false,
}) {
  const [copied, setCopied] = useState(false)
  const [secondsLeft, setSecondsLeft] = useState(() => {
    const diff = Math.floor((new Date(session.otpExpiresAt).getTime() - Date.now()) / 1000)
    return Math.max(0, diff)
  })

  useEffect(() => {
    const target = new Date(session.otpExpiresAt).getTime()
    const update = () => {
      const diff = Math.floor((target - Date.now()) / 1000)
      setSecondsLeft(Math.max(0, diff))
    }
    update()
    const timer = setInterval(update, 1000)
    return () => clearInterval(timer)
  }, [session.otpExpiresAt])

  const isExpired = secondsLeft <= 0 && connectionStatus === 'waiting'
  const meta = STATUS_META[connectionStatus] || STATUS_META.waiting

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(session.otp)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard fallback ignored if blocked
    }
  }

  return (
    <GlassCard glow className="p-6 sm:p-8 animate-scale-in">
      {/* Status & Timer */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <Badge variant={isExpired ? 'default' : meta.variant}>
          <Radio
            className={`h-3.5 w-3.5 ${
              isExpired
                ? 'text-gray-400'
                : connectionStatus === 'connected'
                ? 'text-green-400'
                : 'text-indigo-400 animate-pulse'
            }`}
          />
          {isExpired ? 'Expired' : meta.label}
        </Badge>

        {connectionStatus === 'waiting' && (
          <div
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
              isExpired
                ? 'border-red-500/30 bg-red-500/10 text-red-400'
                : secondsLeft <= 60
                ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                : 'border-white/10 bg-white/5 text-gray-300'
            }`}
          >
            <Clock className="h-3.5 w-3.5" />
            {isExpired ? 'Expired' : `Expires in ${formatCountdown(secondsLeft)}`}
          </div>
        )}
      </div>

      {/* Incoming Connection Request Approval Prompt */}
      {connectionStatus === 'pending_approval' && (
        <div className="mb-6 rounded-2xl border border-violet-500/40 bg-violet-500/10 p-5 animate-slide-up">
          <div className="mb-4 flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-500/20">
              <UserCheck className="h-5 w-5 text-violet-300" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">
                {secondStatus === 'idle' ? 'Incoming Connection Request' : 'Receiver 1 wants to connect'}
              </h3>
              <p className="mt-0.5 text-xs text-gray-300">
                Someone wants to receive your files. Approve them before anything is sent.
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row">
            <Button
              variant="primary"
              className="flex-1 justify-center"
              onClick={() => onApprove?.(1)}
            >
              <CheckCircle2 className="h-4 w-4" />
              Approve Connection
            </Button>
            <Button
              variant="secondary"
              className="flex-1 justify-center border-red-500/30 text-red-300 hover:border-red-500/60 hover:bg-red-500/10"
              onClick={() => onReject?.(1)}
            >
              <UserX className="h-4 w-4" />
              Reject
            </Button>
          </div>
        </div>
      )}

      {secondStatus === 'pending' && (
        <div className="mb-6 rounded-2xl border border-fuchsia-500/40 bg-fuchsia-500/10 p-5 animate-slide-up">
          <div className="mb-4 flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-fuchsia-500/20">
              <Users className="h-5 w-5 text-fuchsia-200" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">Second receiver wants to connect</h3>
              <p className="mt-0.5 text-xs text-gray-300">
                These files can also go to a second person. Approve to open another direct link.
              </p>
            </div>
          </div>
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <Button variant="primary" className="flex-1 justify-center" onClick={() => onApprove?.(2)}>
              <CheckCircle2 className="h-4 w-4" />
              Approve second
            </Button>
            <Button
              variant="secondary"
              className="flex-1 justify-center border-red-500/30 text-red-300 hover:border-red-500/60 hover:bg-red-500/10"
              onClick={() => onReject?.(2)}
            >
              <UserX className="h-4 w-4" />
              Decline
            </Button>
          </div>
        </div>
      )}

      {/* WebRTC Real-time Connection & DataChannel Status */}
      {connectionStatus === 'connected' && (
        <>
          <WebRTCStatusBox
            rtcState={rtcState}
            connectionPath={connectionPath}
            dataChannelState={dataChannelState}
            rtcError={rtcError}
            onReconnect={onReconnect}
            peerLabel={secondStatus === 'approved' ? 'Receiver 1' : ''}
          />
          {secondStatus === 'approved' && (
            <WebRTCStatusBox
              rtcState={secondRtcState}
              connectionPath={secondConnectionPath}
              dataChannelState={secondDataChannelState}
              rtcError={secondRtcError}
              onReconnect={onSecondReconnect}
              peerLabel="Receiver 2"
            />
          )}
          {secondStatus === 'idle' && !isExpired && (
            <div className="mb-6 flex items-center gap-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
              <div className="relative h-12 w-12 shrink-0" aria-hidden="true">
                <span className="absolute inset-0 rounded-full border-2 border-green-400/70" />
                <span className="absolute inset-1.5 rounded-full border border-dashed border-indigo-300/70 animate-orbit" />
                <span className="absolute right-0 top-1 h-2.5 w-2.5 rounded-full bg-indigo-300 shadow-[0_0_10px_rgba(165,180,252,0.9)]" />
              </div>
              <div>
                <p className="text-sm font-semibold text-white">Room for one more person</p>
                <p className="mt-0.5 text-xs text-gray-400">
                  Share these same files with a second person. One session stays single or dual, not a group.
                </p>
              </div>
            </div>
          )}
          <TransferProgressList
            role="sender"
            dataChannelState={
              dataChannelState === 'open' || secondDataChannelState === 'open'
                ? 'open'
                : dataChannelState
            }
            transferState={transferState}
            transferError={transferError}
            fileItems={fileItems}
            overall={overall}
            onStartTransfer={onStartTransfer}
            onCancelTransfer={onCancelTransfer}
            onAddFiles={onAddFiles}
            canAddFiles={canAddFiles}
          />
        </>
      )}

      {/* Heading */}
      <div className="mb-6 text-center">
        <h2 className="text-xl font-bold text-white sm:text-2xl">
          {connectionStatus === 'connected' ? 'Your files are ready to send' : 'Share your files'}
        </h2>
        <p className="mt-1 text-sm text-gray-400">
          {connectionStatus === 'connected'
            ? secondStatus === 'approved'
              ? 'Both people can receive these files. Add more files without starting over.'
              : 'One person is connected. A second person can still receive these same files.'
            : 'The other person enters this 6-digit code to receive your files. It lasts 5 minutes.'}
        </p>
      </div>

      {/* 6-digit OTP Boxes */}
      <div className="mb-6 flex items-center justify-center gap-2 sm:gap-3" aria-label={`6-digit code ${session.otp}`}>
        {session.otp.split('').map((digit, idx) => (
          <div
            key={idx}
            className={`flex h-14 w-11 sm:h-16 sm:w-14 items-center justify-center rounded-xl border
                        text-2xl sm:text-3xl font-extrabold tracking-wider transition-all
                        ${isExpired
                          ? 'border-white/10 bg-white/5 text-gray-600'
                          : connectionStatus === 'connected'
                          ? 'border-green-500/40 bg-green-500/10 text-white'
                          : 'border-violet-500/50 bg-violet-500/10 text-white shadow-glow-sm'
                        }`}
          >
            {digit}
          </div>
        ))}
      </div>

      {/* Optional status notice */}
      {statusMessage && connectionStatus === 'waiting' && (
        <p className="mb-4 text-center text-xs text-amber-300">{statusMessage}</p>
      )}

      {/* Copy & Reset Actions */}
      <div className="mb-6 flex flex-col gap-3 sm:flex-row">
        <Button
          variant="primary"
          className="flex-1 justify-center"
          onClick={handleCopy}
          disabled={isExpired}
        >
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          {copied ? 'Copied to Clipboard!' : 'Copy 6-digit code'}
        </Button>

        <Button
          variant="secondary"
          className="justify-center"
          onClick={onReset}
        >
          <RotateCcw className="h-4 w-4" />
          Cancel Session
        </Button>
      </div>

      {/* Session Metadata Summary */}
      <div className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-xs text-gray-400">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong className="text-gray-200">{session.fileCount}</strong> file{session.fileCount !== 1 ? 's' : ''} queued
            {' '}({formatFileSize(session.totalSize)})
          </span>
          <span className="inline-flex items-center gap-1.5 text-green-400">
            <Shield className="h-3.5 w-3.5" />
            30-min session active · Metadata only
          </span>
        </div>
      </div>
    </GlassCard>
  )
}
