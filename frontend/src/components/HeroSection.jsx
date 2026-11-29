import { ArrowRight, Shield, Zap, Globe, Lock, Wifi } from 'lucide-react'
import Button from './ui/Button.jsx'
import Badge from './ui/Badge.jsx'

const FEATURES = [
  {
    icon: Zap,
    color: 'text-yellow-400',
    bg: 'bg-yellow-400/10',
    title: 'Lightning Fast',
    desc: 'Direct peer-to-peer transfer at your network speed — no server middleman.',
  },
  {
    icon: Lock,
    color: 'text-green-400',
    bg: 'bg-green-400/10',
    title: 'End-to-End Secure',
    desc: 'WebRTC encryption keeps your files private between sender and receiver.',
  },
  {
    icon: Globe,
    color: 'text-blue-400',
    bg: 'bg-blue-400/10',
    title: 'No Account Needed',
    desc: 'Open the app, share your files, done. Zero friction, zero sign-up.',
  },
  {
    icon: Wifi,
    color: 'text-violet-400',
    bg: 'bg-violet-400/10',
    title: 'Any File, Any Size',
    desc: 'Send photos, videos, archives — no size limits imposed by us.',
  },
]

const STATS = [
  { value: 'P2P',  label: 'Direct Transfer'  },
  { value: 'E2E',  label: 'Encrypted'         },
  { value: '0',    label: 'Files Stored'       },
  { value: '∞',    label: 'File Size Limit'    },
]

export default function HeroSection({ onSend, onReceive }) {
  return (
    <section className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-4 pt-24 pb-16 sm:px-6 lg:px-8">

      {/* ── Animated background blobs ── */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="animate-float absolute -top-32 left-1/4 h-96 w-96 rounded-full bg-indigo-600/15 blur-3xl" />
        <div className="animate-float-slow absolute top-1/3 right-0 h-80 w-80 rounded-full bg-violet-600/12 blur-3xl" />
        <div className="animate-float-delay absolute bottom-0 left-0 h-72 w-72 rounded-full bg-blue-600/10 blur-3xl" />
        {/* Dot grid */}
        <div className="absolute inset-0 bg-grid opacity-40" />
      </div>

      <div className="relative z-10 mx-auto max-w-5xl text-center">
        {/* Label */}
        <div className="mb-6 flex justify-center animate-fade-in">
          <span className="section-label">
            <Zap className="h-3 w-3" />
            WebRTC Peer-to-Peer File Sharing
          </span>
        </div>

        {/* Headline */}
        <h1
          className="mb-6 text-5xl font-extrabold leading-[1.1] tracking-tight
                     sm:text-6xl lg:text-7xl animate-slide-up"
          style={{ animationDelay: '0.1s', animationFillMode: 'both' }}
        >
          Transfer Files at the{' '}
          <span className="text-gradient block sm:inline">
            Speed of Light
          </span>
        </h1>

        {/* Subtitle */}
        <p
          className="mx-auto mb-10 max-w-2xl text-lg leading-relaxed text-gray-400
                     sm:text-xl animate-slide-up"
          style={{ animationDelay: '0.2s', animationFillMode: 'both' }}
        >
          Share files directly between browsers — no uploads, no servers, no limits.
          Pick your files and send them.
        </p>

        {/* CTA Buttons */}
        <div
          className="mb-14 flex flex-col items-center justify-center gap-3
                     sm:flex-row animate-slide-up"
          style={{ animationDelay: '0.3s', animationFillMode: 'both' }}
        >
          <Button variant="primary" size="lg" onClick={onSend}>
            <Zap className="h-5 w-5" />
            Send Files Now
            <ArrowRight className="h-5 w-5" />
          </Button>
          <Button variant="secondary" size="lg" onClick={onReceive}>
            <Shield className="h-5 w-5" />
            Receive Files
          </Button>
        </div>

        {/* Stats row */}
        <div
          className="mb-20 flex flex-wrap items-center justify-center gap-6
                     sm:gap-10 animate-fade-in"
          style={{ animationDelay: '0.4s', animationFillMode: 'both' }}
        >
          {STATS.map((s) => (
            <div key={s.label} className="text-center">
              <div className="text-2xl font-extrabold text-gradient sm:text-3xl">{s.value}</div>
              <div className="mt-0.5 text-xs font-medium uppercase tracking-wider text-gray-500">{s.label}</div>
            </div>
          ))}
        </div>

        {/* Feature grid */}
        <div
          id="features"
          className="scroll-mt-24 grid grid-cols-1 gap-4 text-left sm:grid-cols-2 animate-slide-up"
          style={{ animationDelay: '0.5s', animationFillMode: 'both' }}
        >
          {FEATURES.map((f) => {
            const Icon = f.icon
            return (
              <div
                key={f.title}
                className="glass-hover group flex gap-4 rounded-2xl p-5"
              >
                <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${f.bg} transition-transform duration-300 group-hover:scale-110`}>
                  <Icon className={`h-5 w-5 ${f.color}`} />
                </div>
                <div>
                  <h3 className="mb-1 font-semibold text-gray-100">{f.title}</h3>
                  <p className="text-sm leading-relaxed text-gray-400">{f.desc}</p>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}

