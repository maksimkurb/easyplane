import { useEffect, useId, useRef, useState } from "react"

import { AUTH_REQUIRED_EVENT } from "@/api/client"
import { nextBackoffDelay } from "@/lib/realtime-backoff"

export type RealtimeEventType =
  | "hello"
  | "resync"
  | "device.updated"
  | "device.removed"
  | "network.updated"
  | "network.deleted"
  | "policy.updated"
  | "tag.updated"
  | "user_group.updated"
  | "route.updated"
  | "wireguard.updated"
  | "topology.updated"

export interface RealtimeEvent {
  seq: number
  type: RealtimeEventType
  at: string
  orgId: string
  networkId?: string
  deviceId?: string
  topics: string[]
  data: Record<string, unknown>
}

export type RealtimeStatus = "connecting" | "live" | "reconnecting" | "offline"

export interface UseEventStreamOptions {
  /**
   * The network whose map this consumer displays. Several consumers share one
   * tab-wide stream; while a map is open the stream also carries that network's
   * topology snapshots and asks the collector for fast polling there.
   */
  networkId?: string
  /** Marks this consumer as a topology viewer. */
  topology?: boolean
  enabled?: boolean
  /** Called for every event; a ref is used internally so it may change freely. */
  onEvent?: (event: RealtimeEvent) => void
}

export interface UseEventStreamResult {
  status: RealtimeStatus
  /** Sequence of the last received event (used for Last-Event-ID replay). */
  lastSeq: number
  /** Increments when the server could not replay history and a refetch is due. */
  resyncToken: number
}

const EVENT_TYPES: RealtimeEventType[] = [
  "hello",
  "resync",
  "device.updated",
  "device.removed",
  "network.updated",
  "network.deleted",
  "policy.updated",
  "tag.updated",
  "user_group.updated",
  "route.updated",
  "wireguard.updated",
  "topology.updated",
]

interface StreamConsumer {
  id: string
  /** Set by a map page; `undefined` for the shell stream. */
  topologyNetworkId?: string
  onEvent: (event: RealtimeEvent) => void
  onStatus: (status: RealtimeStatus) => void
}

/**
 * One EventSource per tab, shared by every consumer.
 *
 * The panel used to open a shell stream plus a second map stream, so a tab with
 * the map open held two of the four allowed per-user streams. Reloading a few
 * times (or a reverse proxy that keeps the old upstream socket open) then
 * exhausted the cap and the map stayed on "reconnecting". A tab now owns a
 * single stream: when the map opens it upgrades the query to
 * `topology=1&topologyNetworkId=…` and reconnects once; leaving the map drops
 * back to a plain stream.
 */
const consumers = new Map<string, StreamConsumer>()
let source: EventSource | null = null
let retryTimer: ReturnType<typeof setTimeout> | null = null
let attempt = 0
let currentMode: string | null = null
let lastSequence = 0
let sessionProbe: Promise<boolean> | null = null
let authNotified = false
let managerStatus: RealtimeStatus = "offline"

function desiredMode(): string {
  for (const consumer of consumers.values()) {
    if (consumer.topologyNetworkId) {
      return `topology:${consumer.topologyNetworkId}`
    }
  }
  return ""
}

function setStatus(next: RealtimeStatus): void {
  managerStatus = next
  for (const consumer of consumers.values()) consumer.onStatus(next)
}

/** The URL is pure so a test can assert the one-stream query shape. */
export function buildEventStreamUrl(
  topologyNetworkId?: string,
  lastEventId = 0
): string {
  const params = new URLSearchParams()
  if (topologyNetworkId) {
    params.set("topology", "1")
    params.set("topologyNetworkId", topologyNetworkId)
  }
  if (lastEventId > 0) params.set("lastEventId", String(lastEventId))
  const query = params.toString()
  return `/api/events${query ? `?${query}` : ""}`
}

function cleanupSource(): void {
  if (!source) return
  source.close()
  source = null
}

function scheduleReconnect(): void {
  if (consumers.size === 0 || retryTimer) return
  const delay = nextBackoffDelay(attempt)
  attempt += 1
  setStatus("reconnecting")
  retryTimer = setTimeout(() => {
    retryTimer = null
    connect()
  }, delay)
}

function probeSession(): Promise<boolean> {
  if (!sessionProbe) {
    sessionProbe = fetch("/api/auth/me", { credentials: "same-origin" })
      .then((response) => response.ok)
      .catch(() => false)
      .finally(() => {
        sessionProbe = null
      })
  }
  return sessionProbe
}

function connect(): void {
  if (retryTimer) {
    clearTimeout(retryTimer)
    retryTimer = null
  }
  cleanupSource()
  if (consumers.size === 0) {
    currentMode = null
    setStatus("offline")
    return
  }

  const mode = desiredMode()
  currentMode = mode
  const topologyNetworkId = mode.startsWith("topology:")
    ? mode.slice("topology:".length)
    : undefined
  const stream = new EventSource(
    buildEventStreamUrl(topologyNetworkId, lastSequence),
    { withCredentials: true }
  )
  source = stream
  if (managerStatus !== "live") setStatus("connecting")

  const onEvent = (message: Event) => {
    const raw = (message as MessageEvent<string>).data
    if (!raw) return
    let event: RealtimeEvent
    try {
      event = JSON.parse(raw) as RealtimeEvent
    } catch {
      return
    }
    if (typeof event.seq === "number" && event.seq > 0) {
      lastSequence = event.seq
    }
    for (const consumer of consumers.values()) consumer.onEvent(event)
  }

  stream.onopen = () => {
    attempt = 0
    authNotified = false
    setStatus("live")
  }

  for (const type of EVENT_TYPES) {
    stream.addEventListener(type, onEvent)
  }

  stream.onerror = () => {
    if (source !== stream) return
    cleanupSource()
    // A 401/403 cannot be recovered by reconnecting. The endpoint answers
    // with JSON before the stream opens; probe the session to distinguish an
    // expired login from a network error.
    void probeSession().then((ok) => {
      if (consumers.size === 0) return
      if (!ok) {
        setStatus("offline")
        if (!authNotified && typeof window !== "undefined") {
          authNotified = true
          window.dispatchEvent(new Event(AUTH_REQUIRED_EVENT))
        }
        return
      }
      scheduleReconnect()
    })
  }
}

/** Reconnect only when the topology interest (the stream query) changed. */
function syncConnection(): void {
  if (consumers.size === 0) {
    if (retryTimer) {
      clearTimeout(retryTimer)
      retryTimer = null
    }
    cleanupSource()
    currentMode = null
    setStatus("offline")
    return
  }
  const mode = desiredMode()
  if (source && currentMode === mode) return
  if (retryTimer) {
    clearTimeout(retryTimer)
    retryTimer = null
  }
  attempt = 0
  connect()
}

/**
 * One authenticated SSE connection with exponential backoff, shared by the
 * whole tab. The session cookie rides on the same-origin request, so no token
 * ever reaches JavaScript. Reconnects replay history by passing the last event
 * id as a query parameter, because `EventSource` cannot set headers manually.
 */
export function useEventStream(
  options: UseEventStreamOptions = {}
): UseEventStreamResult {
  const { networkId, topology, enabled = true } = options
  const [status, setStatusState] = useState<RealtimeStatus>(
    enabled ? "connecting" : "offline"
  )
  const [lastSeq, setLastSeq] = useState(0)
  const [resyncToken, setResyncToken] = useState(0)

  const handlerRef = useRef(options.onEvent)
  useEffect(() => {
    handlerRef.current = options.onEvent
  }, [options.onEvent])

  const id = useId()

  useEffect(() => {
    if (!enabled) {
      return undefined
    }
    const consumer: StreamConsumer = {
      id,
      ...(topology && networkId ? { topologyNetworkId: networkId } : {}),
      onEvent: (event) => {
        if (typeof event.seq === "number" && event.seq > 0) {
          setLastSeq(event.seq)
        }
        if (event.type === "resync") {
          setResyncToken((value) => value + 1)
        }
        handlerRef.current?.(event)
      },
      onStatus: setStatusState,
    }
    consumers.set(id, consumer)
    syncConnection()
    // Joining an already open stream fires no `open` event of its own.
    if (managerStatus === "live") consumer.onStatus("live")

    return () => {
      consumers.delete(id)
      syncConnection()
    }
  }, [enabled, id, networkId, topology])

  return {
    status: enabled ? status : "offline",
    lastSeq,
    resyncToken,
  }
}
