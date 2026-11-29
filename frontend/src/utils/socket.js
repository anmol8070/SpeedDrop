import { io } from 'socket.io-client'
import { SOCKET_URL } from './config.js'

/**
 * Create a dedicated Socket.IO client.
 * Uses VITE_SOCKET_URL / VITE_API_URL in production (with wss:// over HTTPS)
 * and falls back to the Vite /socket.io proxy in local development.
 */
export function createSocket() {
  const options = {
    path: '/socket.io',
    autoConnect: true,
    transports: ['websocket', 'polling'],
  }

  if (SOCKET_URL) {
    options.secure = SOCKET_URL.startsWith('https://')
    return io(SOCKET_URL, options)
  }

  return io(options)
}
