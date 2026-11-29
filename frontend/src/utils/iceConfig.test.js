import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildRtcConfiguration,
  classifyIceReports,
  connectionStatusLabel,
} from './iceConfig.js'

describe('browser ICE configuration', () => {
  it('keeps direct candidates available and copies only temporary TURN credentials', () => {
    const config = buildRtcConfiguration({
      iceTransportPolicy: 'relay',
      iceServers: [
        { urls: ['stun:stun.example.com:19302'], username: 'ignore', credential: '' },
        {
          urls: [
            'turn:turn.example.com:3478?transport=udp',
            'turn:turn.example.com:3478?transport=tcp',
          ],
          username: '1700000120:speeddrop',
          credential: 'temporary',
          secret: 'must-not-be-copied',
        },
      ],
    })

    assert.equal(config.iceTransportPolicy, 'all')
    assert.equal(config.iceServers[0].username, undefined)
    assert.equal(config.iceServers[1].credential, 'temporary')
    assert.equal(config.iceServers[1].secret, undefined)
    assert.equal(JSON.stringify(config).includes('must-not-be-copied'), false)
    assert.equal(JSON.stringify(config).includes('evan-brass'), false)
  })

  it('falls back to public STUN when the ICE response has no servers', () => {
    const config = buildRtcConfiguration(null)
    assert.equal(config.iceTransportPolicy, 'all')
    assert.ok(config.iceServers[0].urls.includes('stun:stun.l.google.com:19302'))
  })

  it('adds a relay when the server has no TURN so different networks can connect', () => {
    const config = buildRtcConfiguration({
      turnEnabled: false,
      iceServers: [{ urls: ['stun:stun.l.google.com:19302'] }],
    })
    const relay = config.iceServers.find((server) => {
      const urls = Array.isArray(server.urls) ? server.urls : [server.urls]
      return urls.some((url) => url.startsWith('turns:'))
    })
    assert.ok(relay)
    assert.equal(relay.username, 'user')
    assert.equal(relay.credential, 'password')
    assert.equal(config.iceTransportPolicy, 'all')
  })

  it('classifies a selected relay pair separately from a direct pair', () => {
    const direct = classifyIceReports([
      { id: 'local', type: 'local-candidate', candidateType: 'host' },
      { id: 'remote', type: 'remote-candidate', candidateType: 'srflx' },
      {
        id: 'pair',
        type: 'candidate-pair',
        nominated: true,
        state: 'succeeded',
        localCandidateId: 'local',
        remoteCandidateId: 'remote',
      },
    ])
    const relay = classifyIceReports([
      { id: 'local', type: 'local-candidate', candidateType: 'relay' },
      { id: 'remote', type: 'remote-candidate', candidateType: 'relay' },
      {
        id: 'pair',
        type: 'candidate-pair',
        nominated: true,
        state: 'succeeded',
        localCandidateId: 'local',
        remoteCandidateId: 'remote',
      },
    ])

    const selectedByTransport = classifyIceReports([
      { id: 'local', type: 'local-candidate', candidateType: 'host' },
      { id: 'remote', type: 'remote-candidate', candidateType: 'host' },
      {
        id: 'pair',
        type: 'candidate-pair',
        state: 'succeeded',
        localCandidateId: 'local',
        remoteCandidateId: 'remote',
      },
      { id: 'transport', type: 'transport', selectedCandidatePairId: 'pair' },
    ])

    assert.equal(direct, 'direct')
    assert.equal(relay, 'relay')
    assert.equal(selectedByTransport, 'direct')
    assert.equal(classifyIceReports([]), 'unknown')
  })

  it('names Connecting, Direct Connection, Relay Connection, and Failed', () => {
    assert.equal(connectionStatusLabel('connecting', 'checking'), 'Connecting')
    assert.equal(connectionStatusLabel('connected', 'unknown'), 'Connecting')
    assert.equal(connectionStatusLabel('connected', 'direct'), 'Direct Connection')
    assert.equal(connectionStatusLabel('connected', 'relay'), 'Relay Connection')
    assert.equal(connectionStatusLabel('failed', 'direct'), 'Failed')
    assert.equal(connectionStatusLabel('disconnected', 'relay'), 'Failed')
  })
})
