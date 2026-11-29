import {
  X, File, FileImage, FileVideo, FileAudio,
  FileText, FileArchive, FileCode,
} from 'lucide-react'
import { formatFileSize, getFileTypeInfo } from '../../utils/fileValidation.js'

function CategoryIcon({ category }) {
  const cls = 'h-5 w-5'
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

export default function FileListItem({ file, onRemove }) {
  const { category, label, colorClass } = getFileTypeInfo(file)

  return (
    <li className="file-item group">
      <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${colorClass}`}>
        <CategoryIcon category={category} />
      </div>

      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-gray-200" title={file.name}>
          {file.name}
        </p>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-gray-500">
          <span className="font-medium text-gray-400">{label}</span>
          <span aria-hidden="true">·</span>
          <span>{formatFileSize(file.size)}</span>
        </div>
      </div>

      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          className="ml-2 flex h-8 w-8 shrink-0 items-center justify-center
                     rounded-lg text-gray-500 transition-colors
                     hover:bg-red-500/15 hover:text-red-400
                     focus:outline-none focus:ring-2 focus:ring-red-500/40"
          aria-label={`Remove ${file.name}`}
          title="Remove file"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </li>
  )
}
