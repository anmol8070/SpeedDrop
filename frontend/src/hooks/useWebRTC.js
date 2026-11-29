import { useCallback, useEffect, useRef, useState } from 'react'
import { apiUrl } from '../utils/config.js'
import { buildRtcConfiguration, classifyIceReports } from '../utils/iceConfig.js'

function toPlainSdp(description) {
  if (!description) return null
  const json = typeof description.toJSON === 'function' ? description.toJSON() : description
  if (typeof json?.sdp !== 'string' || !json.type) return null
  return { type: json.type, sdp: json.sdp }
}

function toPlainCandidate(candidate) {
  if (!candidate) return null
  const json = typeof candidate.toJSON === 'function' ? candidate.toJSON() : candidate
  if (typeof json?.candidate !== 'string' || json.candidate.length === 0) return null
  return {
    candidate: json.candidate,
    sdpMid: json.sdpMid ?? null,
    sdpMLineIndex: json.sdpMLineIndex ?? null,
    usernameFragment: json.usernameFragment ?? null,
  }
}

const iceConfigCache = new Map()

function hasTurnServer(ice) {
  if (ice?.turnEnabled) return true
  const servers = Array.isArray(ice?.iceServers) ? ice.iceServers : []
  return servers.some((server) => {
    const urls = Array.isArray(server?.urls) ? server.urls : [server?.urls]
    return urls.some((url) => typeof url === 'string' && /^turns?:/i.test(url))
  })
}

const DIRECT_FAILURE = 'Peer connection failed. The browsers could not reach each other directly, and this server has no TURN relay. You can retry on the same network.'
const RELAY_FAILURE = 'Peer connection failed. A direct path was unavailable and the TURN relay did not connect. You can retry.'

function waitForIceGathering(pc, timeoutMs = 2000) {
  if (!pc || pc.signalingState === 'closed' || pc.iceGatheringState === 'complete') {
    return Promise.resolve()
  }
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer)
      pc.removeEventListener('icegatheringstatechange', onChange)
      resolve()
    }
    const onChange = () => {
      if (pc.iceGatheringState === 'complete' || pc.signalingState === 'closed') finish()
    }
    const timer = setTimeout(finish, timeoutMs)
    pc.addEventListener('icegatheringstatechange', onChange)
  })
}

function loadIceConfig(otp, token) {
  const key = `${otp}:${token}`
  let entry = iceConfigCache.get(key)
  if (entry) return entry

  entry = { value: undefined, promise: null }
  entry.promise = fetch(apiUrl('/api/session/ice'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ otp, token }),
  })
    .then(async (response) => {
      const data = await response.json().catch(() => null)
      if (!response.ok || !data?.success) {
        const error = new Error(data?.error || 'Could not load ICE configuration.')
        error.status = response.status
        throw error
      }
      entry.value = data.ice
      return data.ice
    })
    .catch((err) => {
      iceConfigCache.delete(key)
      throw err
    })
  iceConfigCache.set(key, entry)
  return entry
}

/**
 * Manage a WebRTC RTCPeerConnection + DataChannel over an authorized Socket.IO session.
 * ICE servers come from the backend. Direct candidates stay preferred; TURN is
 * only selected when a direct path is unavailable.
 */
export function useWebRTC({ role, socket, otp, token, enabled, slot = 1 }) {
  const [rtcState, setRtcState] = useState('idle') // 'idle' | 'connecting' | 'connected' | 'disconnected' | 'failed'
  const [connectionPath, setConnectionPath] = useState('checking') // 'checking' | 'direct' | 'relay'
  const [dataChannelState, setDataChannelState] = useState('closed') // 'closed' | 'connecting' | 'open'
  const [dataChannel, setDataChannel] = useState(null)
  const [rtcError, setRtcError] = useState('')

  const pcRef = useRef(null)
  const dcRef = useRef(null)
  const pendingCandidatesRef = useRef([])
  const iceErrorRef = useRef('')
  const turnReadyRef = useRef(false)
  const [attempt, setAttempt] = useState(0)

  const cleanup = useCallback(() => {
    pendingCandidatesRef.current = []

    if (dcRef.current) {
      dcRef.current.onopen = null
      dcRef.current.onclose = null
      dcRef.current.onerror = null
      dcRef.current.onmessage = null
      try {
        dcRef.current.close()
      } catch {
        // ignore close errors
      }
      dcRef.current = null
    }

    if (pcRef.current) {
      pcRef.current.onicecandidate = null
      pcRef.current.onconnectionstatechange = null
      pcRef.current.oniceconnectionstatechange = null
      pcRef.current.ondatachannel = null
      try {
        pcRef.current.close()
      } catch {
        // ignore close errors
      }
      pcRef.current = null
    }

    setDataChannel(null)
    setDataChannelState('closed')
    setConnectionPath('checking')
    setRtcState('idle')
  }, [])

  const reconnect = useCallback(() => {
    setRtcError('')
    cleanup()
    setAttempt((n) => n + 1)
  }, [cleanup])

  // Ask Render for ICE servers as soon as the session exists, while the
  // other person is still reading the code. Approval then does not wait on it.
  useEffect(() => {
    if (!otp || !token) return undefined
    loadIceConfig(otp, token).promise.catch(() => {})
    return undefined
  }, [otp, token])

  useEffect(() => {
    if (!enabled || !socket || !otp || !token) {
      cleanup()
      return undefined
    }

    let disposed = false
    const queuedSignals = []
    iceErrorRef.current = ''
    setRtcError('')
    setConnectionPath('checking')
    setRtcState('connecting')
    setDataChannelState('connecting')

    const readConnectionPath = async (tries = 0) => {
      const peer = pcRef.current
      if (!peer || disposed) return
      try {
        const stats = await peer.getStats()
        const reports = []
        stats.forEach((report) => reports.push(report))
        const path = classifyIceReports(reports)
        if (disposed) return
        if (path !== 'unknown') {
          setConnectionPath(path)
          return
        }
      } catch {
        // A later stats read can still classify the selected pair.
      }
      if (!disposed && tries < 4) {
        setTimeout(() => readConnectionPath(tries + 1), 400)
      }
    }

    const attachDataChannel = (channel) => {
      dcRef.current = channel
      channel.binaryType = 'arraybuffer'
      setDataChannel(channel)
      setDataChannelState(channel.readyState === 'open' ? 'open' : 'connecting')

      channel.onopen = () => {
        if (!disposed) {
          setDataChannelState('open')
          setRtcState('connected')
          readConnectionPath()
        }
      }

      channel.onclose = () => {
        if (!disposed) {
          setDataChannelState('closed')
        }
      }

      channel.onerror = () => {
        if (!disposed) {
          setRtcError('WebRTC DataChannel encountered an error.')
        }
      }
    }

    let usedRetry = false
    let retrying = false

    const showFailure = () => {
      setRtcState('failed')
      setDataChannelState((current) => (current === 'open' ? 'open' : 'closed'))
      setRtcError(
        iceErrorRef.current
          || (turnReadyRef.current ? RELAY_FAILURE : DIRECT_FAILURE)
      )
    }

    const restartSender = async () => {
      const pc = pcRef.current
      if (!pc || role !== 'sender' || pc.signalingState === 'closed') {
        showFailure()
        return
      }
      try {
        if (pc.signalingState === 'have-local-offer') {
          await pc.setLocalDescription({ type: 'rollback' })
        }
        const nextOffer = await pc.createOffer({ iceRestart: true })
        if (disposed || pcRef.current !== pc) return
        await pc.setLocalDescription(nextOffer)
        await waitForIceGathering(pc)
        if (disposed || pcRef.current !== pc) return
        const plain = toPlainSdp(pc.localDescription)
        if (!plain) {
          showFailure()
          return
        }
        socket.emit('webrtc:offer', { otp, token, slot, sdp: plain })
        setRtcError('')
        setRtcState('connecting')
        setTimeout(() => {
          if (disposed || pcRef.current !== pc) return
          if (pc.iceConnectionState === 'failed' || pc.connectionState === 'failed') {
            showFailure()
          }
        }, 800)
      } catch {
        if (!disposed) showFailure()
      }
    }

    const syncConnectionState = () => {
      const pc = pcRef.current
      if (disposed || !pc) return
      const iceState = pc.iceConnectionState
      const state = iceState === 'failed' || pc.connectionState === 'failed'
        ? 'failed'
        : (pc.connectionState || iceState)
      if (state === 'connected' || state === 'completed') {
        setRtcError('')
        setRtcState('connected')
        readConnectionPath()
      } else if (state === 'failed') {
        if (role === 'sender' && !usedRetry && !retrying) {
          usedRetry = true
          retrying = true
          setRtcError('')
          setRtcState('connecting')
          restartSender().finally(() => {
            retrying = false
          })
          return
        }
        if (retrying) return
        showFailure()
      } else if (state === 'disconnected') {
        setRtcState('disconnected')
      } else if (state === 'closed') {
        setRtcState('idle')
      } else {
        setRtcState('connecting')
      }
    }

    const flushPendingCandidates = async () => {
      const pc = pcRef.current
      if (!pc) return
      while (pendingCandidatesRef.current.length > 0) {
        const candidate = pendingCandidatesRef.current.shift()
        try {
          await pc.addIceCandidate(new RTCIceCandidate(candidate))
        } catch {
          // Ignore stale candidates
        }
      }
    }

    const handleOffer = async ({ sdp }) => {
      const pc = pcRef.current
      if (role !== 'receiver' || disposed || !sdp || !pc) return
      try {
        if (pc.signalingState !== 'stable') {
          try {
            await pc.setLocalDescription({ type: 'rollback' })
          } catch {
            // The next description can still replace a failed negotiation.
          }
        }
        await pc.setRemoteDescription(new RTCSessionDescription(sdp))
        await flushPendingCandidates()
        const created = await pc.createAnswer()
        await pc.setLocalDescription(created)
        await waitForIceGathering(pc)
        if (disposed || pcRef.current !== pc) return
        const answer = toPlainSdp(pc.localDescription)
        if (!answer) return
        socket.emit('webrtc:answer', {
          otp,
          token,
          slot,
          sdp: answer,
        })
      } catch (err) {
        if (!disposed) {
          setRtcState('failed')
          setRtcError(err?.message || 'Failed to process WebRTC offer.')
        }
      }
    }

    const handleAnswer = async ({ sdp, slot: incomingSlot }) => {
      const pc = pcRef.current
      if (role !== 'sender' || disposed || !sdp || !pc) return
      if ((incomingSlot || 1) !== slot) return
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(sdp))
        await flushPendingCandidates()
      } catch (err) {
        if (!disposed) {
          setRtcState('failed')
          setRtcError(err?.message || 'Failed to process WebRTC answer.')
        }
      }
    }

    const handleIceCandidate = async ({ candidate, slot: incomingSlot }) => {
      const pc = pcRef.current
      if (disposed || !candidate || !pc) return
      if (role === 'sender' && (incomingSlot || 1) !== slot) return
      if (!pc.remoteDescription) {
        pendingCandidatesRef.current.push(candidate)
        return
      }
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate))
      } catch {
        // Ignore invalid/late ICE candidates
      }
    }

    const handleWebRtcError = ({ error }) => {
      if (disposed || !error) return
      // One rejected candidate must not abort a DataChannel that is still opening.
      if (error.includes('ICE candidate')) return
      setRtcError(error)
      setRtcState('failed')
    }

    const queueUntilPeer = (name, payload) => {
      if (!pcRef.current) {
        queuedSignals.push({ name, payload })
        return true
      }
      return false
    }

    const onOffer = (payload) => {
      if (queueUntilPeer('offer', payload)) return
      handleOffer(payload)
    }
    const onAnswer = (payload) => {
      if (queueUntilPeer('answer', payload)) return
      handleAnswer(payload)
    }
    const onCandidate = (payload) => {
      if (queueUntilPeer('candidate', payload)) return
      handleIceCandidate(payload)
    }

    socket.on('webrtc:offer', onOffer)
    socket.on('webrtc:answer', onAnswer)
    socket.on('webrtc:ice-candidate', onCandidate)
    socket.on('webrtc:error', handleWebRtcError)

    const announceReady = () => {
      if (!disposed) socket.emit('webrtc:ready', { otp, token, slot })
    }
    socket.on('connect', announceReady)
    if (socket.connected) announceReady()

    const startPeer = (ice) => {
      if (disposed) return
      const pc = new RTCPeerConnection(buildRtcConfiguration(ice))
      pcRef.current = pc
      pc.onconnectionstatechange = syncConnectionState
      pc.oniceconnectionstatechange = syncConnectionState
      pc.addEventListener('icecandidateerror', (event) => {
        if (disposed) return
        const url = String(event?.url || '')
        const code = event?.errorCode
        const turnUrl = url.startsWith('turn:') || url.startsWith('turns:')
        if (!turnUrl && code !== 401 && code !== 438) return
        const message = code === 401 || code === 438
          ? 'TURN authentication failed. A direct connection will still be used when it is available.'
          : 'TURN relay could not be reached. A direct connection will still be used when it is available.'
        iceErrorRef.current = message
        setRtcError(message)
      })
      pc.onicecandidate = (event) => {
        if (disposed) return
        const candidate = toPlainCandidate(event.candidate)
        if (!candidate) return
        socket.emit('webrtc:ice-candidate', { otp, token, slot, candidate })
      }

      if (role === 'sender') {
        const channel = pc.createDataChannel('speeddrop-files', { ordered: true })
        attachDataChannel(channel)
        pc.createOffer()
          .then((offer) => pc.setLocalDescription(offer))
          .then(() => waitForIceGathering(pc))
          .then(() => {
            if (!disposed && pcRef.current === pc) {
              const offer = toPlainSdp(pc.localDescription)
              if (!offer) return
              socket.emit('webrtc:offer', { otp, token, slot, sdp: offer })
            }
          })
          .catch((err) => {
            if (!disposed) {
              setRtcState('failed')
              setRtcError(err?.message || 'Failed to create WebRTC offer.')
            }
          })
      } else {
        pc.ondatachannel = (event) => {
          if (!disposed && event.channel) {
            attachDataChannel(event.channel)
          }
        }
      }

      const pending = queuedSignals.splice(0)
      for (const signal of pending) {
        if (signal.name === 'offer') handleOffer(signal.payload)
        else if (signal.name === 'answer') handleAnswer(signal.payload)
        else if (signal.name === 'candidate') handleIceCandidate(signal.payload)
      }
    }

    const iceEntry = loadIceConfig(otp, token)
    // The offer has to include TURN when the server has one. Prefetch usually
    // finishes while the other person is still reading the code. If it has not,
    // wait for that response before gathering, so a late config is not dropped
    // after setLocalDescription.
    const startWithIce = (ice) => {
      if (disposed) return
      turnReadyRef.current = hasTurnServer(buildRtcConfiguration(ice))
      startPeer(ice ?? null)
    }
    if (iceEntry.value) {
      startWithIce(iceEntry.value)
    } else {
      iceEntry.promise.then((ice) => startWithIce(ice)).catch(() => startWithIce(null))
    }

    return () => {
      disposed = true
      socket.off('connect', announceReady)
      socket.off('webrtc:offer', onOffer)
      socket.off('webrtc:answer', onAnswer)
      socket.off('webrtc:ice-candidate', onCandidate)
      socket.off('webrtc:error', handleWebRtcError)
      cleanup()
    }
  }, [enabled, socket, otp, token, role, slot, attempt, cleanup])

  return {
    rtcState,
    connectionPath,
    dataChannelState,
    dataChannel,
    rtcError,
    reconnect,
    cleanup,
  }
}
