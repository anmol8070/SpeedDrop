import { useState } from 'react'
import {
  Download, CheckCircle2, XCircle, Loader2,
  Send, Ban, AlertCircle, Gauge, Check, Plus,
  File, FileImage, FileVideo, FileAudio,
  FileText, FileArchive, FileCode,
} from 'lucide-react'
import Button from './Button.jsx'
import { formatFileSize, getFileTypeInfo } from '../../utils/fileValidation.js'
import { formatSpeed } from '../../utils/fileTransferProtocol.js'

function CategoryIcon({ category }) {
  const cls = 'h-4 w-4'
  switch (category) {
    case 'image':    return <FileImage className={cls} />
    case 'video':    return <FileVideo className={cls} />
    case 'audio':    return <FileAudio className={cls} />
    case 'document': return <FileText className={cls} />
    case 'archive':  return <FileArchive className={cls} />
    case 'code':     return <FileCode className={cls} />
    default:         return <File className={cls} />
  }
}

const TRANSFER_STATUS_LABELS = {
  pending: 'Queued',
  transferring: 'Receiving',
  completed: 'Received',
  cancelled: 'Cancelled',
  error: 'Failed',
}

export default function TransferProgressList({
  role,
  dataChannelState,
  transferState,
  transferError,
  fileItems,
  downloadStates = {},
  overall,
  onStartTransfer,
  onCancelTransfer,
  onDownloadFile,
  onDownloadAll,
  onAddFiles,
  canAddFiles = false,
}) {
  const [savingAll, setSavingAll] = useState(false)
  const isOpen = dataChannelState === 'open'
  const completedCount = fileItems.filter((f) => f.status === 'completed').length
  const readyCount = fileItems.filter((item) => item.status === 'completed' && item.blob).length
  const hasPending = fileItems.some((item) => item.status === 'pending' || item.status === 'cancelled' || item.status === 'error')
  const activeFile = fileItems.find((item) => item.status === 'transferring')
  const activeNumber = activeFile ? fileItems.findIndex((item) => item.index === activeFile.index) + 1 : 0
  const shownPercent = transferState === 'completed' ? 100 : overall.percent
  const shownTransferred = transferState === 'completed' ? overall.totalBytes : overall.transferredBytes

  return (
    <div className="mb-6 space-y-4">
      {/* Overall Progress Card */}
      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold uppercase tracking-wider text-gray-300">
            Overall Progress ({completedCount}/{fileItems.length} files)
          </span>
          <div className="flex items-center gap-3 text-gray-400">
            <span className="inline-flex items-center gap-1 font-medium text-indigo-300">
              <Gauge className="h-3.5 w-3.5" />
              {formatSpeed(overall.speedBps)}
            </span>
            <span>
              {formatFileSize(shownTransferred)} / {formatFileSize(overall.totalBytes)}
            </span>
          </div>
        </div>

        <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
          <div
            className={`h-full rounded-full transition-all duration-200 ${
              transferState === 'completed'
                ? 'bg-gradient-to-r from-green-500 to-emerald-400'
                : transferState === 'error' || transferState === 'cancelled'
                ? 'bg-red-500'
                : 'bg-gradient-to-r from-blue-500 via-indigo-500 to-violet-500'
            }`}
            style={{ width: `${shownPercent}%` }}
          />
        </div>

        <div className="mt-2 flex items-center justify-between text-xs text-gray-500">
          <span>
            {transferState === 'idle' &&
              (role === 'sender'
                ? (isOpen
                  ? 'DataChannel is open. Click Transfer files.'
                  : 'Waiting for the DataChannel to open.')
                : 'Waiting for the sender to click Transfer files.')}
            {transferState === 'transferring' &&
              (activeFile
                ? `Sending file ${activeNumber} of ${fileItems.length}, one by one.`
                : 'Sending files one by one.')}
            {transferState === 'completed' &&
              (role === 'receiver'
                ? 'All files received. Download all of them, or save any file on its own.'
                : 'All files transferred successfully!')}
            {transferState === 'cancelled' && 'Transfer cancelled.'}
            {transferState === 'error' && 'Transfer interrupted.'}
          </span>
          <span className="font-semibold text-gray-300">{shownPercent}%</span>
        </div>
      </div>

      {/* Error / Cancelled Notice */}
      {transferError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-xs text-red-300"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <span>{transferError}</span>
        </div>
      )}

      {role === 'sender' && isOpen && transferState === 'idle' && hasPending && (
        <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-3 text-xs text-indigo-100">
          DataChannel is open. Click Transfer files.
          {fileItems.length > 1 ? ' Multiple files are sent one by one.' : ''}
        </div>
      )}

      {/* Sender Controls */}
      {role === 'sender' && (
        <div className="flex flex-col gap-2.5 sm:flex-row">
          {isOpen && (transferState === 'idle' || transferState === 'cancelled' || transferState === 'error') && hasPending && (
            <Button
              variant="primary"
              className="flex-1 justify-center"
              onClick={onStartTransfer}
            >
              <Send className="h-4 w-4" />
              {completedCount > 0 ? 'Transfer new files' : 'Transfer files'}
            </Button>
          )}

          {canAddFiles && transferState !== 'transferring' && (
            <Button
              variant="secondary"
              className="flex-1 justify-center"
              onClick={onAddFiles}
            >
              <Plus className="h-4 w-4" />
              Add files on this connection
            </Button>
          )}

          {transferState === 'transferring' && (
            <Button
              variant="secondary"
              className="flex-1 justify-center border-red-500/30 text-red-300 hover:border-red-500/60 hover:bg-red-500/10"
              onClick={onCancelTransfer}
            >
              <Ban className="h-4 w-4" />
              Cancel Transfer
            </Button>
          )}
        </div>
      )}

      {role === 'receiver' && fileItems.length > 0 && (
        <Button
          variant="primary"
          className="w-full justify-center"
          disabled={readyCount === 0 || savingAll}
          onClick={async () => {
            if (!onDownloadAll) return
            setSavingAll(true)
            try {
              await onDownloadAll()
            } finally {
              setSavingAll(false)
            }
          }}
        >
          {savingAll ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Saving files…
            </>
          ) : (
            <>
              <Download className="h-4 w-4" />
              {readyCount > 0 ? `Download all (${readyCount})` : 'Download all'}
            </>
          )}
        </Button>
      )}

      {/* Individual File List */}
      <ul className="max-h-80 space-y-2.5 overflow-y-auto pr-1">
        {fileItems.map((item) => {
          const { category, label, colorClass } = getFileTypeInfo(item)
          const dlState = downloadStates[item.index] || { status: 'idle', error: '' }
          const isReady = item.status === 'completed' && Boolean(item.blob)
          const isDownloading = dlState.status === 'downloading'
          const isDownloaded = dlState.status === 'downloaded'
          const hasDownloadError = dlState.status === 'error'

          return (
            <li
              key={`${item.name}-${item.index}`}
              className="rounded-xl border border-white/[0.08] bg-white/5 p-3.5"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${colorClass}`}
                  >
                    <CategoryIcon category={category} />
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-gray-200" title={item.name}>
                      {item.name}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-500">
                      <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${colorClass}`}>
                        {label}
                      </span>
                      <span>
                        {formatFileSize(item.transferredBytes)} / {formatFileSize(item.size)}
                      </span>
                      <span className="font-semibold text-gray-300">{item.percent}%</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          item.status === 'completed'
                            ? 'bg-green-500/15 text-green-300'
                            : item.status === 'transferring'
                            ? 'bg-indigo-500/15 text-indigo-300'
                            : item.status === 'error' || item.status === 'cancelled'
                            ? 'bg-red-500/15 text-red-300'
                            : 'bg-white/10 text-gray-400'
                        }`}
                      >
                        {role === 'sender' && item.status === 'transferring'
                          ? 'Sending'
                          : role === 'sender' && item.status === 'completed'
                          ? 'Sent'
                          : TRANSFER_STATUS_LABELS[item.status] || 'Queued'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Individual Download Button (Receiver) or Status Icon (Sender) */}
                {role === 'receiver' ? (
                  <div className="shrink-0 sm:ml-2">
                    <Button
                      variant={isDownloaded ? 'secondary' : 'primary'}
                      size="sm"
                      className="w-full justify-center sm:w-auto"
                      disabled={!isReady || isDownloading}
                      onClick={() => onDownloadFile?.(item)}
                      aria-label={`Download ${item.name}`}
                    >
                      {isDownloading ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Saving…
                        </>
                      ) : isDownloaded ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-green-400" />
                          Downloaded
                        </>
                      ) : hasDownloadError ? (
                        <>
                          <Download className="h-3.5 w-3.5" />
                          Retry Download
                        </>
                      ) : (
                        <>
                          <Download className="h-3.5 w-3.5" />
                          Download file
                        </>
                      )}
                    </Button>
                  </div>
                ) : (
                  <div className="shrink-0">
                    {item.status === 'completed' ? (
                      <CheckCircle2 className="h-5 w-5 text-green-400" />
                    ) : item.status === 'transferring' ? (
                      <Loader2 className="h-5 w-5 animate-spin text-indigo-400" />
                    ) : item.status === 'error' || item.status === 'cancelled' ? (
                      <XCircle className="h-5 w-5 text-red-400" />
                    ) : (
                      <span className="text-xs text-gray-500">Queued</span>
                    )}
                  </div>
                )}
              </div>

              {/* Individual Progress Bar */}
              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className={`h-full rounded-full transition-all duration-150 ${
                    item.status === 'completed'
                      ? 'bg-green-500'
                      : item.status === 'error' || item.status === 'cancelled'
                      ? 'bg-red-500'
                      : 'bg-indigo-500'
                  }`}
                  style={{ width: `${item.percent}%` }}
                />
              </div>

              {/* Per-file Download Error */}
              {hasDownloadError && dlState.error && (
                <p role="alert" className="mt-2 flex items-center gap-1.5 text-xs text-red-300">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-400" />
                  <span>{dlState.error}</span>
                </p>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
