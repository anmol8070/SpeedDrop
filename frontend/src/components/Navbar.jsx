import { useState } from 'react'
import { Zap, Menu, X, Github, ArrowRight } from 'lucide-react'
import Button from './ui/Button.jsx'

const NAV_LINKS = [
  { label: 'How it works', href: '#how' },
  { label: 'Features',     href: '#features' },
  { label: 'Open Source',  href: '#open' },
]

export default function Navbar({ onSend, onReceive, onNavigate }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const openSection = (event, href) => {
    event.preventDefault()
    onNavigate?.(href.slice(1))
    setMenuOpen(false)
  }

  return (
    <header className="fixed inset-x-0 top-0 z-50">
      {/* Top gradient line */}
      <div className="h-px w-full bg-gradient-to-r from-transparent via-indigo-500 to-transparent opacity-60" />

      <nav className="glass border-b border-white/5 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6 lg:px-8">

          {/* ── Logo ── */}
          <a
            href="/"
            className="flex items-center gap-2.5 select-none group"
          >
            <div className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 shadow-glow-sm transition-shadow duration-300 group-hover:shadow-glow-violet">
              <Zap className="h-5 w-5 text-white" strokeWidth={2.5} />
            </div>
            <span className="text-xl font-extrabold tracking-tight">
              Speed<span className="text-gradient">Drop</span>
            </span>
          </a>

          {/* ── Desktop nav ── */}
          <ul className="hidden items-center gap-6 md:flex">
            {NAV_LINKS.map((l) => (
              <li key={l.label}>
                <a
                  href={l.href}
                  onClick={(event) => openSection(event, l.href)}
                  className="text-sm font-medium text-gray-400 transition-colors hover:text-gray-100"
                >
                  {l.label}
                </a>
              </li>
            ))}
          </ul>

          {/* ── Desktop CTA ── */}
          <div className="hidden items-center gap-3 md:flex">
            <Button variant="secondary" size="sm" onClick={onReceive}>
              Receive Files
            </Button>
            <Button variant="primary" size="sm" onClick={onSend}>
              Send Files
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>

          {/* ── Mobile hamburger ── */}
          <button
            onClick={() => setMenuOpen((p) => !p)}
            className="btn-ghost rounded-lg p-2 md:hidden"
            aria-label="Toggle menu"
          >
            {menuOpen
              ? <X className="h-5 w-5" />
              : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {/* ── Mobile menu ── */}
        {menuOpen && (
          <div className="border-t border-white/5 px-4 pb-4 md:hidden animate-slide-up">
            <ul className="mt-3 space-y-1">
              {NAV_LINKS.map((l) => (
                <li key={l.label}>
                  <a
                    href={l.href}
                    onClick={(event) => openSection(event, l.href)}
                    className="block rounded-xl px-4 py-2.5 text-sm font-medium text-gray-300
                               transition-colors hover:bg-white/5 hover:text-white"
                  >
                    {l.label}
                  </a>
                </li>
              ))}
            </ul>
            <div className="mt-4 flex flex-col gap-2">
              <Button variant="secondary" onClick={() => { onReceive(); setMenuOpen(false) }}>
                Receive Files
              </Button>
              <Button variant="primary" onClick={() => { onSend(); setMenuOpen(false) }}>
                Send Files <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </nav>
    </header>
  )
}

