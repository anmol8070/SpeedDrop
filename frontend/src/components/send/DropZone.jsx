import { Upload } from 'lucide-react'

const SUPPORTED_BADGES = ['Images', 'Videos', 'Audio', 'Documents', 'Archives', 'Any file']

export default function DropZone({
  inputRef,
  dragging,
  hasFiles,
  disabled = false,
  onDragOver,
  onDragLeave,
  onDrop,
  onFilesSelected,
}) {
  const handleInputChange = (e) => {
    if (e.target.files?.length) {
      onFilesSelected(e.target.files)
    }
    // Reset input so re-selecting a previously removed file triggers onChange
    e.target.value = ''
  }

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label="Drop files here or click to browse"
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onClick={() => !disabled && inputRef.current?.click()}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !disabled) {
          e.preventDefault()
          inputRef.current?.click()
        }
      }}
      className={`relative mb-6 cursor-pointer overflow-hidden rounded-2xl
                  border-2 border-dashed p-8 sm:p-10 text-center
                  transition-all duration-300 select-none
                  focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 focus:ring-offset-[#07070f]
                  ${dragging
                    ? 'border-indigo-500 bg-indigo-500/10 scale-[1.01]'
                    : 'border-white/15 bg-white/[0.03] hover:border-indigo-500/60 hover:bg-indigo-500/5'
                  }`}
    >
      <input
        ref={inputRef}
        type="file"
        multiple
        className="hidden"
        onChange={handleInputChange}
      />

      {dragging && (
        <div className="pointer-events-none absolute inset-0 rounded-2xl border-2 border-indigo-400 animate-pulse" />
      )}

      <div
        className={`mx-auto mb-4 flex h-14 w-14 sm:h-16 sm:w-16 items-center justify-center
                    rounded-2xl transition-all duration-300
                    ${dragging ? 'bg-indigo-500/25 scale-110' : 'bg-white/5'}`}
      >
        <Upload
          className={`h-7 w-7 transition-colors duration-300
                      ${dragging ? 'text-indigo-400' : 'text-gray-400'}`}
          strokeWidth={1.5}
        />
      </div>

      <p className="mb-1 text-base font-semibold text-gray-200">
        {dragging ? 'Release to add files…' : 'Drag & drop files here'}
      </p>
      <p className="text-sm text-gray-500">
        or{' '}
        <span className="font-medium text-indigo-400 hover:text-indigo-300">
          browse to upload
        </span>
        {' '}— max 20 files, up to 100 MB total
      </p>

      {!hasFiles && (
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {SUPPORTED_BADGES.map((label) => (
            <span
              key={label}
              className="rounded-full bg-white/5 px-3 py-1 text-xs font-medium text-gray-500"
            >
              {label}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

