import { EyeOff, KeyRound, ShieldCheck } from 'lucide-react'

const POINTS = [
  {
    icon: EyeOff,
    title: 'Files stay in the browser',
    desc: 'The transfer runs peer to peer. SpeedDrop never stores the file contents.',
  },
  {
    icon: KeyRound,
    title: 'You approve who joins',
    desc: 'A 6-digit code lets someone join. You accept one person, or a second, before the files are sent.',
  },
  {
    icon: ShieldCheck,
    title: 'The link is encrypted',
    desc: 'WebRTC encrypts the path between the two browsers. No account is required.',
  },
]

export default function PrivacySection() {
  return (
    <section id="privacy" className="scroll-mt-24 px-4 pb-24 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-4xl">
        <div className="mb-10 text-center">
          <span className="section-label mb-4 inline-flex">
            <ShieldCheck className="h-3 w-3" />
            Privacy
          </span>
          <h2 className="mt-4 text-3xl font-extrabold tracking-tight sm:text-4xl">
            Your files are not uploaded
          </h2>
          <p className="mt-3 text-gray-400">
            The server only keeps the short-lived 6-digit code and the file names long enough to connect you. The files themselves are not uploaded.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          {POINTS.map((point) => {
            const Icon = point.icon
            return (
              <div key={point.title} className="glass rounded-2xl p-5">
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-green-500/10">
                  <Icon className="h-5 w-5 text-green-400" />
                </div>
                <h3 className="mb-1 font-semibold text-gray-100">{point.title}</h3>
                <p className="text-sm leading-relaxed text-gray-400">{point.desc}</p>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}
