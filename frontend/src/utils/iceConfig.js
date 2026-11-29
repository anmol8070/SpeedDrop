const DEFAULT_STUN = [
  'stun:stun.l.google.com:19302',
  'stun:stun1.l.google.com:19302',
]

function usableUrls(urls) {
  if (typeof urls === 'string' && urls.trim()) return urls.trim()
  if (!Array.isArray(urls)) return null
  const clean = urls.filter((url) => typeof url === 'string' && url.trim())
  return clean.length ? clean : null
}

/**
 * Build the RTCPeerConnection config from the authenticated ICE response.
 * iceTransportPolicy stays "all" so host and server-reflexive candidates
 * are preferred, and TURN relay is only selected when those fail.
 */
export function buildRtcConfiguration(ice) {
  const source = Array.isArray(ice?.iceServers) ? ice.iceServers : []
  const iceServers = []

  for (const server of source) {
    const urls = usableUrls(server?.urls)
    if (!urls) continue
    const entry = { urls }
    if (typeof server.username === 'string' && server.username && typeof server.credential === 'string' && server.credential) {
      entry.username = server.username
      entry.credential = server.credential
    }
    iceServers.push(entry)
  }

  return {
    iceServers: iceServers.length ? iceServers : [{ urls: DEFAULT_STUN }],
    iceTransportPolicy: 'all',
  }
}

function candidateType(report) {
  if (!report) return ''
  return report.candidateType || report.type || ''
}

/**
 * Classify the selected ICE pair.
 * A relay candidate on either side means the transfer is using TURN.
 */
export function classifyIceReports(reports) {
  if (!Array.isArray(reports) || reports.length === 0) return 'unknown'

  const byId = new Map(reports.filter((report) => report?.id).map((report) => [report.id, report]))
  const pairs = reports.filter((report) => report?.type === 'candidate-pair')
  const transport = reports.find((report) => report?.type === 'transport' && report.selectedCandidatePairId)
  const selected = (transport && byId.get(transport.selectedCandidatePairId))
    || pairs.find((pair) => pair.nominated && pair.state === 'succeeded')
    || pairs.find((pair) => pair.selected)
    || pairs.find((pair) => pair.state === 'succeeded')

  if (!selected) return 'unknown'

  const types = [
    candidateType(byId.get(selected.localCandidateId)),
    candidateType(byId.get(selected.remoteCandidateId)),
  ]
  if (types.includes('relay')) return 'relay'
  if (types.some((type) => type && type !== 'candidate-pair')) return 'direct'
  return 'unknown'
}

/**
 * Visible connection status. Direct stays first; relay is reported only
 * after ICE actually selects a relayed pair.
 */
export function connectionStatusLabel(rtcState, connectionPath) {
  if (rtcState === 'failed' || rtcState === 'disconnected') return 'Failed'
  if (rtcState === 'connected' && connectionPath === 'relay') return 'Relay Connection'
  if (rtcState === 'connected' && connectionPath === 'direct') return 'Direct Connection'
  return 'Connecting'
}
