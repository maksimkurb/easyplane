import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import { requireRole } from "../app/auth-hooks.js";
import type { AppContext } from "../app/context.js";
import type { RealtimeEvent } from "./events.js";
import { RealtimeLimitError } from "./hub.js";

/** Keep-alive comment interval; proxies must not idle the stream out. */
export const SSE_HEARTBEAT_SECONDS = 15;
/**
 * A slow consumer is disconnected rather than buffered without limit. The
 * browser reconnects, gets `resync` and refetches, so nothing is lost.
 */
export const SSE_MAX_BUFFERED_BYTES = 1_000_000;

const eventStreamQuerySchema = z.object({
  /** Filter delivery to one network. */
  networkId: z.string().uuid().optional(),
  /** `1` marks the stream as a topology map viewer (drives adaptive polling). */
  topology: z.enum(["0", "1"]).optional(),
  /**
   * The network whose map this stream displays. Kept separate from
   * `networkId`: the tab shares one stream for every page, so general events
   * must keep flowing while only this map is polled fast.
   */
  topologyNetworkId: z.string().uuid().optional(),
  /**
   * Reconnect cursor. `EventSource` cannot set headers, so the client passes
   * the last seen id here; the `Last-Event-ID` header is honoured as well.
   */
  lastEventId: z.coerce.number().int().nonnegative().optional(),
});

function sseHeaders(): Record<string, string> {
  return {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-cache, no-transform",
    connection: "keep-alive",
    // nginx and friends buffer proxied responses by default, which breaks SSE.
    "x-accel-buffering": "no",
  };
}

function serialize(event: RealtimeEvent): string {
  return `id: ${event.seq}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}

/**
 * `GET /api/events` — server-sent events for the panel.
 *
 * Authenticated with the session cookie (EventSource sends cookies for
 * same-origin requests), role-checked by the same pre-handler as every other
 * API route, and bounded per user by `RealtimeHub`. The endpoint is hidden from
 * the OpenAPI document because a generated JSON client cannot consume a
 * stream; docs/REALTIME.md documents the contract instead.
 */
export function registerEventRoutes(
  app: FastifyInstance,
  context: AppContext,
): void {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.get(
    "/api/events",
    {
      schema: {
        operationId: "streamEvents",
        tags: ["system"],
        hide: true,
        querystring: eventStreamQuerySchema,
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const { query } = request as FastifyRequest & {
        query: z.infer<typeof eventStreamQuerySchema>;
      };
      // Every role may read; the check runs before the stream is opened.
      const auth = requireRole(request, ["admin", "member", "viewer"]);

      const write = (event: RealtimeEvent): void => {
        if (reply.raw.destroyed || reply.raw.writableEnded) return;
        if (reply.raw.writableLength > SSE_MAX_BUFFERED_BYTES) {
          // Slow consumer: drop the stream instead of growing memory. The
          // client reconnects with backoff and receives `resync`.
          request.log.warn(
            { userId: auth.user.id, buffered: reply.raw.writableLength },
            "closing a slow SSE stream",
          );
          reply.raw.destroy();
          return;
        }
        reply.raw.write(serialize(event));
      };

      let subscription;
      try {
        subscription = context.realtime.subscribe(
          {
            userId: auth.user.id,
            orgId: auth.organisation.id,
            role: auth.user.role,
            email: auth.user.email,
          },
          {
            networkIds: query.networkId ? [query.networkId] : undefined,
            topics:
              query.topology === "1" || query.topologyNetworkId
                ? ["topology"]
                : undefined,
            ...(query.topologyNetworkId
              ? { topologyNetworkIds: [query.topologyNetworkId] }
              : {}),
            lastEventId: query.lastEventId ?? parseLastEventId(request),
          },
          write,
        );
      } catch (error) {
        if (error instanceof RealtimeLimitError) {
          return reply
            .code(error.statusCode)
            .send({ error: error.message, code: error.code });
        }
        throw error;
      }

      // Release the per-user slot as soon as either side of the socket goes
      // away, including an abort that arrived while the stream was being set
      // up. Listeners are attached before the first write so a client that
      // reloads immediately cannot leave an orphaned subscription behind (the
      // 429-after-a-few-reloads bug).
      let cleaned = false;
      let heartbeat: ReturnType<typeof setInterval> | null = null;
      const cleanup = (): void => {
        if (cleaned) return;
        cleaned = true;
        if (heartbeat) clearInterval(heartbeat);
        subscription.close();
      };
      request.raw.on("close", cleanup);
      request.raw.on("error", cleanup);
      request.raw.on("aborted", cleanup);
      reply.raw.on("close", cleanup);
      reply.raw.on("error", cleanup);
      if (request.raw.destroyed || reply.raw.destroyed) {
        cleanup();
        return reply;
      }

      // From here on the response is a raw event stream; Fastify must not try
      // to serialise or close it.
      reply.hijack();
      reply.raw.writeHead(200, sseHeaders());

      // Base reconnect hint for the browser; the client also applies its own
      // exponential backoff (docs/REALTIME.md §4).
      reply.raw.write("retry: 3000\n\n");
      write({
        seq: 0,
        type: "hello",
        at: new Date().toISOString(),
        orgId: auth.organisation.id,
        topics: [],
        data: {
          user: {
            id: auth.user.id,
            email: auth.user.email,
            role: auth.user.role,
          },
          heartbeatSeconds: SSE_HEARTBEAT_SECONDS,
          maxPerUser: context.realtime.maxPerUser,
        },
      });
      if (subscription.resync) {
        write({
          seq: context.realtime.lastSequence,
          type: "resync",
          at: new Date().toISOString(),
          orgId: auth.organisation.id,
          topics: [],
          data: { reason: "last-event-id is no longer available" },
        });
      }
      for (const event of subscription.replay) write(event);

      heartbeat = setInterval(() => {
        if (reply.raw.destroyed || reply.raw.writableEnded) return;
        // A comment frame keeps the connection alive and is ignored by the
        // browser's EventSource parser. A dead socket surfaces as an `error`
        // event, which the listener above turns into `cleanup()`.
        reply.raw.write(`: keep-alive ${Date.now()}\n\n`);
      }, SSE_HEARTBEAT_SECONDS * 1000);
      heartbeat.unref?.();

      // The response stays open until the client disconnects.
      return reply;
    },
  );
}

function parseLastEventId(request: FastifyRequest): number | undefined {
  const header = request.headers["last-event-id"];
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw) return undefined;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export { serialize as serializeSseEvent };
