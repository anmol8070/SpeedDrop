import { Wifi, RefreshCw, Loader2, CheckCircle2, AlertTriangle, RadioTower } from 'lucide-react'
import Button from './Button.jsx'
import { connectionStatusLabel } from '../../utils/iceConfig.js'

const STATE_CONFIG = {
  Connecting: {
    icon: Loader2,
    spin: true,
    title: 'Connecting',
    desc: 'Trying a direct connection first. TURN relay is used only if that path fails.',
    boxClass: 'border-indigo-500/30 bg-indigo-500/10 text-indigo-200',
    iconClass: 'text-indigo-400',
  },
  'Direct Connection': {
    icon: CheckCircle2,
    spin: false,
    title: 'Direct Connection',
    desc: 'The browsers are connected directly. The TURN relay is not carrying this transfer.',
    boxClass: 'border-green-500/30 bg-green-500/10 text-green-200',
    iconClass: 'text-green-400',
  },
  'Relay Connection': {
    icon: RadioTower,
    spin: false,
    title: 'Relay Connection',
    desc: 'A direct path was not available, so this transfer is using the TURN relay.',
    boxClass: 'border-amber-500/30 bg-amber-500/10 text-amber-200',
    iconClass: 'text-amber-300',
  },
  Failed: {
    icon: AlertTriangle,
    spin: false,
    title: 'Failed',
    desc: 'The connection failed. You can retry.',
    boxClass: 'border-red-500/30 bg-red-500/10 text-red-200',
    iconClass: 'text-red-400',
  },
}

export default function WebRTCStatusBox({
  rtcState,
  connectionPath = 'checking',
  dataChannelState,
  rtcError,
  onReconnect,
}) {
  if (!rtcState || rtcState === 'idle') return null

  const label = connectionStatusLabel(rtcState, connectionPath)
  const cfg = STATE_CONFIG[label] || STATE_CONFIG.Connecting
  const Icon = cfg.icon
  const showRetry = (rtcState === 'failed' || rtcState === 'disconnected') && typeof onReconnect === 'function'
  const description = rtcState === 'disconnected'
    ? 'The connection was interrupted. You can retry.'
    : (rtcError || cfg.desc)

  return (
    <div className={`mb-6 rounded-2xl border p-4 animate-slide-up ${cfg.boxClass}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${cfg.iconClass} ${cfg.spin ? 'animate-spin' : ''}`} />
          <div>
            <p className="text-sm font-semibold">{cfg.title}</p>
            <p className="mt-0.5 text-xs opacity-80">{description}</p>
            <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-black/25 px-2.5 py-0.5 text-[11px] font-medium">
              <Wifi className="h-3 w-3" />
              DataChannel: <span className="uppercase">{dataChannelState}</span>
            </div>
          </div>
        </div>

        {showRetry && (
          <Button variant="secondary" size="sm" onClick={onReconnect}>
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </Button>
        )}
      </div>
    </div>
  )
}

