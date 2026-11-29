// Glassmorphism card wrapper
export default function GlassCard({
  children,
  className = '',
  hover = false,
  glow = false,
  onClick,
  as: Tag = 'div',
}) {
  return (
    <Tag
      onClick={onClick}
      className={`
        glass rounded-2xl
        ${hover ? 'glass-hover cursor-pointer' : ''}
        ${glow ? 'shadow-glow-sm' : ''}
        ${onClick ? 'cursor-pointer' : ''}
        ${className}
      `}
    >
      {children}
    </Tag>
  )
}

