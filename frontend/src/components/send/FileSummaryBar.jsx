import { CheckCircle2, Trash2 } from 'lucide-react'
import { formatFileSize, MAX_FILES, MAX_TOTAL_SIZE } from '../../utils/fileValidation.js'

export default function FileSummaryBar({ fileCount, totalSize, onClearAll }) {
  const sizePercent = Math.min(100, Math.round((totalSize / MAX_TOTAL_SIZE) * 100))
  const nearLimit = sizePercent >= 85 || fileCount >= MAX_FILES - 2

  return (
    <div className="mb-4 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-medium text-gray-200">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-green-400" />
          <span>
            {fileCount} / {MAX_FILES} file{fileCount !== 1 ? 's' : ''}
          </span>
          <span className="text-gray-600" aria-hidden="true">·</span>
          <span className="text-gray-400">
            {formatFileSize(totalSize)} / 100 MB
          </span>
        </div>

        <button
          type="button"
          onClick={onClearAll}
          className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/20
                     bg-red-500/10 px-2.5 py-1 text-xs font-medium text-red-400
                     transition-colors hover:bg-red-500/20 hover:text-red-300
                     focus:outline-none focus:ring-2 focus:ring-red-500/40"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Clear All
        </button>
      </div>

      {/* Capacity progress bar */}
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
        <div
          className={`h-full rounded-full transition-all duration-300 ${
            nearLimit
              ? 'bg-gradient-to-r from-amber-500 to-rose-500'
              : 'bg-gradient-to-r from-blue-500 via-indigo-500 to-violet-500'
          }`}
          style={{ width: `${sizePercent}%` }}
        />
      </div>
    </div>
  )
}

