import { resolveWsUrl } from '../utils/wsUrl'

export type WsEventHandler<T = unknown> = (payload: T) => void

export interface WsServerMessage<T = unknown> {
  event: string
  room?: string
  data: T
}

export class WebSocketService {
  private socket: WebSocket | null = null
  private reconnectAttempts = 0
  private readonly maxReconnectDelay = 30000 // 30s max backoff
  private readonly baseReconnectDelay = 1000 // 1s initial
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private listeners = new Map<string, Set<WsEventHandler<any>>>()
  private activeRooms = new Set<string>()
  private isIntentionallyClosed = false
  private hasConnectedBefore = false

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
    this.isIntentionallyClosed = false
    if (
      this.socket &&
      (this.socket.readyState === WebSocket.CONNECTING || this.socket.readyState === WebSocket.OPEN)
    ) {
      return
    }

    try {
      const url = customUrl || resolveWsUrl('/ws')
      this.socket = new WebSocket(url)

      this.socket.onopen = () => {
        const wasReconnection = this.hasConnectedBefore
        this.hasConnectedBefore = true
        this.reconnectAttempts = 0

        // Tự động tham gia lại các room đang theo dõi trước khi rớt mạng
        this.activeRooms.forEach((room) => {
          this.send('join_room', { room })
        })

        this.emit('connection:open', { wasReconnection })
        if (wasReconnection) {
          this.emit('connection:reconnected', {})
        }
      }

      this.socket.onmessage = (event: MessageEvent) => {
        try {
          const raw = typeof event.data === 'string' ? event.data : String(event.data)
          const message: WsServerMessage = JSON.parse(raw)
          if (message && message.event) {
            this.emit(message.event, message.data)
          }
        } catch (err) {
          console.error('[WebSocket] Lỗi phân tích thông điệp:', err)
        }
      }

      this.socket.onerror = (error) => {
        this.emit('connection:error', error)
      }

      this.socket.onclose = (event: CloseEvent) => {
        this.emit('connection:close', { code: event.code, reason: event.reason })

        // Nếu mã lỗi 4001 hoặc 4003 (Token không hợp lệ / cấm truy cập), không thử lại liên tục
        if (event.code === 4001 || event.code === 4003) {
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

  public scheduleReconnect(): void {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer)

    // Exponential Backoff + Jitter (+-20%)
    const backoff = Math.min(
      this.baseReconnectDelay * Math.pow(1.5, this.reconnectAttempts),
      this.maxReconnectDelay
    )
    const jitter = Math.round(backoff * (0.8 + Math.random() * 0.4))
    this.reconnectAttempts++

    this.reconnectTimer = setTimeout(() => {
      this.connect()
    }, jitter)
  }

  public disconnect(): void {
    this.isIntentionallyClosed = true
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

  public joinRoom(room: string): void {
    this.activeRooms.add(room)
    if (this.isConnected()) {
      this.send('join_room', { room })
    }
  }

  public leaveRoom(room: string): void {
    this.activeRooms.delete(room)
    if (this.isConnected()) {
      this.send('leave_room', { room })
    }
  }

  public send(event: string, data: unknown): void {
    if (this.isConnected() && this.socket) {
      this.socket.send(JSON.stringify({ event, data }))
    }
  }

  public isConnected(): boolean {
    return this.socket?.readyState === WebSocket.OPEN
  }

  public getActiveRooms(): string[] {
    return Array.from(this.activeRooms)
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
