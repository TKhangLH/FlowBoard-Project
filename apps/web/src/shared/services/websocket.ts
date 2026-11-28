import { resolveWsUrl } from '../utils/wsUrl'
import { currentApiAccessToken } from '../../features/auth/apiSession'

function isAccessTokenExpiring(): boolean {
  const payload = currentApiAccessToken()?.split('.')[1]
  if (!payload) return false
  try {
    const claims: { exp?: unknown } | null = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')))
    // Allow time for the handshake. The gateway still verifies the token.
    return typeof claims?.exp === 'number' && claims.exp * 1000 <= Date.now() + 5000
  } catch {
    return false
  }
}

export type WsEventHandler<T = unknown> = (payload: T) => void

export interface WsServerMessage<T = unknown> {
  eventId?: string
  type?: string
  event?: string
  boardId?: string
  actorUserId?: string
  clientId?: string
  timestamp?: string
  payload?: T
  data?: T
}

export class WebSocketService {
  private socket: WebSocket | null = null
  private reconnectAttempts = 0
  private readonly maxReconnectDelay = 30000 // 30s max backoff
  private readonly baseReconnectDelay = 1000 // 1s initial
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private listeners = new Map<string, Set<WsEventHandler<any>>>()
  private activeBoardIds = new Set<string>()
  private activeRooms = new Set<string>()
  private isIntentionallyClosed = false
  private hasConnectedBefore = false
  private onAuthFailure?: () => void | boolean | Promise<void | boolean>
  private authRefreshInProgress = false
  private generation = 0

  public setAuthFailureCallback(cb: () => void | boolean | Promise<void | boolean>) {
    this.onAuthFailure = cb
  }

  constructor() {
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('online', () => {
        if (!this.isConnected() && !this.isIntentionallyClosed) {
          this.reconnectAttempts = 0
          this.connect()
        }
      })
    }
  }

  public connect(customUrl?: string): void {
    if (this.authRefreshInProgress) return
    this.isIntentionallyClosed = false
    if (
      this.socket &&
      (this.socket.readyState === WebSocket.CONNECTING || this.socket.readyState === WebSocket.OPEN)
    ) {
      return
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    const generation = ++this.generation
    const isCurrent = () => generation === this.generation && !this.isIntentionallyClosed

    // Browsers don't expose HTTP 401 from a rejected WebSocket handshake.
    if (!customUrl && this.onAuthFailure && isAccessTokenExpiring()) {
      this.recoverAuthentication(isCurrent)
      return
    }

    try {
      const url = customUrl || resolveWsUrl('/ws')
      this.socket = new WebSocket(url)

      this.socket.onopen = () => {
        if (!isCurrent()) return
        const wasReconnection = this.hasConnectedBefore
        this.hasConnectedBefore = true
        this.reconnectAttempts = 0

        // Tham gia lại các Board đang theo dõi
        this.activeBoardIds.forEach((boardId) => {
          this.send({ type: 'join_board', boardId })
        })

        // Tương thích ngược với các room khác
        this.activeRooms.forEach((room) => {
          if (!room.startsWith('board:')) {
            this.send('join_room', { room })
          }
        })

        this.emit('connection:open', { wasReconnection })
        if (wasReconnection) {
          this.emit('connection:reconnected', {})
        }
      }

      this.socket.onmessage = (event: MessageEvent) => {
        if (!isCurrent()) return
        try {
          const raw = typeof event.data === 'string' ? event.data : String(event.data)
          const message: WsServerMessage = JSON.parse(raw)
          if (message) {
            const eventType = message.type || message.event
            if (eventType) {
              const eventData =
                message.payload !== undefined
                  ? typeof message.payload === 'object' && message.payload !== null
                    ? {
                        ...message.payload,
                        boardId: message.boardId ?? (message.payload as Record<string, unknown>).boardId,
                      }
                    : message.payload
                  : message.data !== undefined
                    ? message.data
                    : message

              this.emit(eventType, eventData)
            }
          }
        } catch (err) {
          console.error('[WebSocket] Lỗi phân tích thông điệp:', err)
        }
      }

      this.socket.onerror = (error) => {
        if (!isCurrent()) return
        this.emit('connection:error', error)
      }

      this.socket.onclose = (event: CloseEvent) => {
        if (!isCurrent()) return
        if (this.authRefreshInProgress) return
        this.emit('connection:close', { code: event.code, reason: event.reason })

        // 4401 / 4001: Token không hợp lệ hoặc hết hạn
        if (event.code === 4401 || event.code === 4001) {
          this.recoverAuthentication(isCurrent)
          return
        }

        // 4403 / 4003: Bị từ chối quyền truy cập / thành viên bị xóa
        if (event.code === 4403 || event.code === 4003) {
          console.warn('[WebSocket] Bị từ chối quyền truy cập (mã: ' + event.code + ')')
          return
        }

        if (!this.isIntentionallyClosed) {
          this.scheduleReconnect()
        }
      }
    } catch {
      this.scheduleReconnect()
    }
  }

  private recoverAuthentication(isCurrent: () => boolean): void {
    const refresh = this.onAuthFailure
    if (!refresh || !isCurrent()) return
    this.authRefreshInProgress = true
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    void Promise.resolve().then(() => isCurrent() ? refresh() : false).then(recovered => {
      if (!isCurrent()) return
      this.authRefreshInProgress = false
      if (recovered === true && !isAccessTokenExpiring()) this.connect()
      else this.disconnect()
    }).catch(() => {
      if (isCurrent()) this.disconnect()
    })
  }

  public scheduleReconnect(): void {
    if (this.isIntentionallyClosed || this.authRefreshInProgress) return
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer)

    // Exponential Backoff + Jitter (+-20%)
    const backoff = Math.min(
      this.baseReconnectDelay * Math.pow(1.5, this.reconnectAttempts),
      this.maxReconnectDelay
    )
    const jitter = Math.round(backoff * (0.8 + Math.random() * 0.4))
    this.reconnectAttempts++

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      this.connect()
    }, jitter)
  }

  public disconnect(): void {
    this.isIntentionallyClosed = true
    this.generation++
    this.authRefreshInProgress = false
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    if (this.socket) {
      this.socket.close()
      this.socket = null
    }
    this.hasConnectedBefore = false
    this.reconnectAttempts = 0
  }

  public joinBoard(boardId: string): void {
    const cleanId = boardId.replace(/^board:/, '').toLowerCase()
    this.activeBoardIds.add(cleanId)
    this.activeRooms.add(`board:${cleanId}`)
    if (this.isConnected()) {
      this.send({ type: 'join_board', boardId: cleanId })
    }
  }

  public leaveBoard(boardId: string): void {
    const cleanId = boardId.replace(/^board:/, '').toLowerCase()
    this.activeBoardIds.delete(cleanId)
    this.activeRooms.delete(`board:${cleanId}`)
    if (this.isConnected()) {
      this.send({ type: 'leave_board', boardId: cleanId })
    }
  }

  // Tương thích ngược với interface room cũ
  public joinRoom(room: string): void {
    if (room.startsWith('board:')) {
      this.joinBoard(room.slice(6))
    } else {
      this.activeRooms.add(room)
      if (this.isConnected()) {
        this.send('join_room', { room })
      }
    }
  }

  public leaveRoom(room: string): void {
    if (room.startsWith('board:')) {
      this.leaveBoard(room.slice(6))
    } else {
      this.activeRooms.delete(room)
      if (this.isConnected()) {
        this.send('leave_room', { room })
      }
    }
  }

  public ping(): void {
    if (this.isConnected()) {
      this.send({ type: 'ping' })
    }
  }

  public send(payload: unknown): void
  public send(event: string, data?: unknown): void
  public send(first: string | unknown, second?: unknown): void {
    if (this.isConnected() && this.socket) {
      if (typeof first === 'string' && second !== undefined) {
        this.socket.send(JSON.stringify({ event: first, data: second }))
      } else {
        this.socket.send(typeof first === 'string' ? first : JSON.stringify(first))
      }
    }
  }

  public isConnected(): boolean {
    return this.socket?.readyState === WebSocket.OPEN
  }

  public getActiveRooms(): string[] {
    return Array.from(this.activeRooms)
  }

  public getActiveBoardIds(): string[] {
    return Array.from(this.activeBoardIds)
  }

  public on<T = unknown>(event: string, handler: WsEventHandler<T>): () => void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set())
    }
    this.listeners.get(event)!.add(handler as WsEventHandler<any>)

    return () => {
      this.listeners.get(event)?.delete(handler as WsEventHandler<any>)
    }
  }

  public emit(event: string, data: unknown): void {
    const handlers = this.listeners.get(event)
    if (handlers) {
      handlers.forEach((fn) => fn(data))
    }
  }
}

export const wsService = new WebSocketService()
