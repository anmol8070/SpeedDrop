import { Upload, Download, ArrowRight, Zap, Shield } from 'lucide-react'

const MODES = [
  {
    id: 'send',
    icon: Upload,
    gradient: 'from-blue-500 to-indigo-600',
    glow: 'shadow-glow-blue',
    glowHover: 'group-hover:shadow-glow-blue',
    borderHover: 'hover:border-blue-500/50',
    bgHover: 'hover:bg-blue-500/5',
    iconBg: 'bg-blue-500/15',
    iconColor: 'text-blue-400',
    badgeBg: 'bg-blue-500/10 text-blue-300 border-blue-500/20',
    arrowColor: 'text-blue-400',
    title: 'Send Files',
    subtitle: 'Share instantly',
    desc: 'Drag & drop any file and get a 6-digit code. Share the code — your friend receives the file directly.',
    badge: 'No size limit',
    steps: ['Drop your files', 'Get a code', 'Share & done'],
  },
  {
    id: 'receive',
    icon: Download,
    gradient: 'from-violet-500 to-purple-600',
    glow: 'shadow-glow-violet',
    glowHover: 'group-hover:shadow-glow-violet',
    borderHover: 'hover:border-violet-500/50',
    bgHover: 'hover:bg-violet-500/5',
    iconBg: 'bg-violet-500/15',
    iconColor: 'text-violet-400',
    badgeBg: 'bg-violet-500/10 text-violet-300 border-violet-500/20',
    arrowColor: 'text-violet-400',
    title: 'Receive Files',
    subtitle: 'Enter & download',
    desc: 'Got a 6-digit code from someone? Enter it here and start downloading the file directly to your device.',
    badge: 'Encrypted',
    steps: ['Enter the code', 'Connect to peer', 'Download file'],
  },
]

export default function ModeSelector({ onSelect }) {
  return (
    <section
      id="how"
      className="relative scroll-mt-24 px-4 pb-24 sm:px-6 lg:px-8"
    >
      <div className="mx-auto max-w-4xl">
        {/* Section header */}
        <div className="mb-10 text-center">
          <span className="section-label mb-4 inline-flex">
            <Zap className="h-3 w-3" />
            Get Started
          </span>
          <h2 className="mt-4 text-3xl font-extrabold tracking-tight sm:text-4xl">
            What would you like to do?
          </h2>
          <p className="mt-3 text-gray-400">
            Choose your role — both sides need SpeedDrop open in their browser.
          </p>
        </div>

        {/* Mode cards */}
        <div className="grid gap-5 sm:grid-cols-2">
          {MODES.map((mode) => {
            const Icon = mode.icon
            return (
              <button
                key={mode.id}
                onClick={() => onSelect(mode.id)}
                className={`group relative overflow-hidden rounded-2xl border border-white/[0.08]
                            bg-white/[0.03] p-7 text-left backdrop-blur-sm
                            transition-all duration-300
                            ${mode.borderHover} ${mode.bgHover}
                            hover:-translate-y-1 hover:shadow-glass
                            focus:outline-none focus:ring-2 focus:ring-indigo-500
                            focus:ring-offset-2 focus:ring-offset-[#07070f]
                            active:scale-[0.98]`}
              >
                {/* Gradient corner blob */}
                <div
                  className={`absolute -right-10 -top-10 h-32 w-32 rounded-full
                              bg-gradient-to-br ${mode.gradient} opacity-10
                              blur-2xl transition-opacity duration-300
                              group-hover:opacity-20`}
                />

                {/* Icon */}
                <div className={`mb-5 flex h-14 w-14 items-center justify-center rounded-2xl
                                 ${mode.iconBg} transition-transform duration-300
                                 group-hover:scale-110`}>
                  <Icon className={`h-7 w-7 ${mode.iconColor}`} strokeWidth={1.75} />
                </div>

                {/* Badge */}
                <span className={`mb-3 inline-flex items-center gap-1.5 rounded-full border
                                  px-2.5 py-0.5 text-xs font-medium ${mode.badgeBg}`}>
                  <Shield className="h-3 w-3" />
                  {mode.badge}
                </span>

                {/* Title */}
                <h3 className="mb-1 text-2xl font-bold text-white">{mode.title}</h3>
                <p className="mb-1 text-sm font-medium text-gray-400">{mode.subtitle}</p>

                {/* Description */}
                <p className="mb-6 text-sm leading-relaxed text-gray-500">{mode.desc}</p>

                {/* Step dots */}
                <ol className="mb-6 space-y-1.5">
                  {mode.steps.map((step, i) => (
                    <li key={step} className="flex items-center gap-2.5 text-sm text-gray-400">
                      <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full
                                        bg-gradient-to-br ${mode.gradient} text-xs font-bold text-white`}>
                        {i + 1}
                      </span>
                      {step}
                    </li>
                  ))}
                </ol>

                {/* CTA row */}
                <div className={`flex items-center gap-1 text-sm font-semibold
                                 ${mode.arrowColor} transition-gap duration-300`}>
                  {mode.title}
                  <ArrowRight
                    className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1"
                  />
                </div>
              </button>
            )
          })}
        </div>
      </div>
    </section>
  )
}

