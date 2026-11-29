// Small decorative badge / pill
export default function Badge({ children, variant = 'default', className = '' }) {
  const variants = {
    default:  'bg-white/10 text-gray-300 border-white/10',
    blue:     'bg-blue-500/15 text-blue-300 border-blue-500/25',
    violet:   'bg-violet-500/15 text-violet-300 border-violet-500/25',
    green:    'bg-green-500/15 text-green-300 border-green-500/25',
    indigo:   'bg-indigo-500/15 text-indigo-300 border-indigo-500/25',
  }
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1
        text-xs font-medium ${variants[variant]} ${className}`}
    >
      {children}
    </span>
  )
}

