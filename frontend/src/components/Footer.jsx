import { Zap, Shield, Github, Heart } from 'lucide-react'

const LINKS = [
  { label: 'How it works', href: '#how' },
  { label: 'Features',     href: '#features' },
  { label: 'Privacy',      href: '#privacy' },
]

export default function Footer({ onSend, onReceive, onNavigate }) {
  return (
    <footer
      id="open"
      className="relative border-t border-white/5 bg-[#05050a]/80 backdrop-blur-xl"
    >
      {/* Top subtle gradient divider */}
      <div className="h-px w-full bg-gradient-to-r from-transparent via-violet-500/40 to-transparent" />

      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid gap-10 md:grid-cols-4">
          {/* ── Brand ── */}
          <div className="md:col-span-2">
            <a href="/" className="mb-4 inline-flex items-center gap-2.5 select-none group">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 shadow-glow-sm">
                <Zap className="h-5 w-5 text-white" strokeWidth={2.5} />
              </div>
              <span className="text-xl font-extrabold tracking-tight">
                Speed<span className="text-gradient">Drop</span>
              </span>
            </a>
            <p className="max-w-sm text-sm leading-relaxed text-gray-500">
              Instant peer-to-peer file sharing powered by WebRTC. Your files travel
              directly between browsers — never stored on any server.
            </p>

            <div className="mt-5 inline-flex items-center gap-2 rounded-full border border-green-500/20 bg-green-500/10 px-3 py-1 text-xs font-medium text-green-400">
              <Shield className="h-3.5 w-3.5" />
              End-to-End Encrypted P2P
            </div>
          </div>

          {/* ── Quick Actions ── */}
          <div>
            <h4 className="mb-4 text-xs font-semibold uppercase tracking-widest text-gray-400">
              Transfer
            </h4>
            <ul className="space-y-2.5 text-sm">
              <li>
                <button
                  onClick={onSend}
                  className="text-gray-500 transition-colors hover:text-indigo-400"
                >
                  Send Files
                </button>
              </li>
              <li>
                <button
                  onClick={onReceive}
                  className="text-gray-500 transition-colors hover:text-violet-400"
                >
                  Receive Files
                </button>
              </li>
            </ul>
          </div>

          {/* ── Navigation ── */}
          <div>
            <h4 className="mb-4 text-xs font-semibold uppercase tracking-widest text-gray-400">
              Product
            </h4>
            <ul className="space-y-2.5 text-sm">
              {LINKS.map((l) => (
                <li key={l.label}>
                  <a
                    href={l.href}
                    className="text-gray-500 transition-colors hover:text-gray-200"
                    onClick={(event) => {
                      event.preventDefault()
                      onNavigate?.(l.href.slice(1))
                    }}
                  >
                    {l.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* ── Bottom bar ── */}
        <div className="mt-12 flex flex-col items-center justify-between gap-4 border-t border-white/5 pt-8 sm:flex-row">
          <p className="text-xs text-gray-600">
            © {new Date().getFullYear()} SpeedDrop. Built for fast, private sharing.
          </p>
          <div className="flex items-center gap-4 text-xs text-gray-600">
            <span className="inline-flex items-center gap-1">
              Made with <Heart className="h-3.5 w-3.5 text-violet-400" /> using React & Tailwind
            </span>
            <a
              href="https://github.com/anmol8070/SpeedDrop"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-gray-500 transition-colors hover:text-white"
              aria-label="GitHub"
            >
              <Github className="h-4 w-4" />
              <span>GitHub</span>
            </a>
          </div>
        </div>
      </div>
    </footer>
  )
}

