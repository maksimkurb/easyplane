import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import { requireAuth, requireRole } from "../app/auth-hooks.js";
import type { AppContext } from "../app/context.js";
import {
  deviceSchema,
  deviceTagsSchema,
  dnsNameSchema,
  dnsRecordSchema,
  okSchema,
  paramsDeviceSchema,
  paramsDnsRecordSchema,
  paramsNetworkSchema,
  renameDeviceSchema,
  saveDnsRecordSchema,
} from "../app/schemas.js";
import { DEFAULT_MAGIC_DNS_ZONE, normalizeDnsZone } from "../domain/magic-dns.js";
import { pushNetworkDevices } from "../services/push-service.js";
import { invalid } from "../services/errors.js";

/** MagicDNS names, device renames and tags (policy subjects). */
export function registerDnsRoutes(
  app: FastifyInstance,
  context: AppContext,
): void {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.get(
    "/api/networks/:networkId/dns",
    {
      schema: {
        operationId: "listMagicDnsNames",
        tags: ["dns"],
        params: paramsNetworkSchema,
        response: {
          200: z.object({
            enabled: z.boolean(),
            zone: z.string(),
            /**
             * EasyTier keeps the DNS zone in local client flags, not in
             * NetworkConfig, so a client must be started with this flag.
             */
            clientFlag: z.string(),
            defaultZone: z.string(),
            names: z.array(dnsNameSchema),
            /** Names added by hand: for a device or for a host in its home LAN. */
            records: z.array(dnsRecordSchema),
          }),
        },
      },
    },
    async (request) => {
      const auth = requireAuth(request);
      const network = await context.networks.requireNetwork(
        auth.organisation.id,
        request.params.networkId,
      );
      const names = await context.networks.resolvedNames(
        auth.organisation.id,
        request.params.networkId,
      );
      return {
        enabled: network.magicDnsEnabled,
        zone: network.magicDnsZone,
        clientFlag:
          network.magicDnsZone === DEFAULT_MAGIC_DNS_ZONE
            ? ""
            : `--tld-dns-zone ${network.magicDnsZone}`,
        defaultZone: DEFAULT_MAGIC_DNS_ZONE,
        names,
        records: await context.networks.dnsRecords(
          auth.organisation.id,
          request.params.networkId,
        ),
      };
    },
  );

  const repushNames = (networkId: string) =>
    pushNetworkDevices(context.db, context.push, networkId, "dns names updated");

  typed.post(
    "/api/networks/:networkId/dns/records",
    {
      schema: {
        operationId: "createDnsRecord",
        tags: ["dns"],
        params: paramsNetworkSchema,
        body: saveDnsRecordSchema,
        response: { 201: dnsRecordSchema },
      },
    },
    async (request, reply) => {
      const auth = requireRole(request, ["admin"]);
      const { networkId } = request.params;
      const record = await context.networks.saveDnsRecord(
        auth.organisation.id,
        auth.user.id,
        networkId,
        null,
        request.body,
      );
      await repushNames(networkId);
      return reply.code(201).send(record);
    },
  );

  typed.put(
    "/api/networks/:networkId/dns/records/:recordId",
    {
      schema: {
        operationId: "updateDnsRecord",
        tags: ["dns"],
        params: paramsDnsRecordSchema,
        body: saveDnsRecordSchema,
        response: { 200: dnsRecordSchema },
      },
    },
    async (request) => {
      const auth = requireRole(request, ["admin"]);
      const { networkId, recordId } = request.params;
      const record = await context.networks.saveDnsRecord(
        auth.organisation.id,
        auth.user.id,
        networkId,
        recordId,
        request.body,
      );
      await repushNames(networkId);
      return record;
    },
  );

  typed.delete(
    "/api/networks/:networkId/dns/records/:recordId",
    {
      schema: {
        operationId: "deleteDnsRecord",
        tags: ["dns"],
        params: paramsDnsRecordSchema,
        response: { 200: okSchema },
      },
    },
    async (request) => {
      const auth = requireRole(request, ["admin"]);
      const { networkId, recordId } = request.params;
      await context.networks.deleteDnsRecord(
        auth.organisation.id,
        auth.user.id,
        networkId,
        recordId,
      );
      await repushNames(networkId);
      return { status: "ok" as const };
    },
  );

  typed.put(
    "/api/devices/:deviceId/hostname",
    {
      schema: {
        operationId: "renameDevice",
        tags: ["dns"],
        params: paramsDeviceSchema,
        body: renameDeviceSchema,
        response: { 200: deviceSchema },
      },
    },
    async (request) => {
      const auth = requireRole(request, ["admin", "member"]);
      return context.devices.rename(
        {
          orgId: auth.organisation.id,
          userId: auth.user.id,
          role: auth.user.role,
        },
        request.params.deviceId,
        request.body.dnsName,
      );
    },
  );

  typed.put(
    "/api/devices/:deviceId/tags",
    {
      schema: {
        operationId: "setDeviceTags",
        tags: ["policy"],
        params: paramsDeviceSchema,
        body: deviceTagsSchema,
        response: { 200: deviceSchema },
      },
    },
    async (request) => {
      const auth = requireRole(request, ["admin", "member"]);
      return context.devices.setTags(
        {
          orgId: auth.organisation.id,
          userId: auth.user.id,
          role: auth.user.role,
        },
        request.params.deviceId,
        request.body.tags.map((tag) => tag.toLowerCase()),
      );
    },
  );

  typed.put(
    "/api/devices/:deviceId/owner",
    {
      schema: {
        operationId: "setDeviceOwner",
        tags: ["policy"],
        params: paramsDeviceSchema,
        body: z.object({ userId: z.string().uuid().nullable() }).strict(),
        response: { 200: deviceSchema },
      },
    },
    async (request) => {
      const auth = requireRole(request, ["admin"]);
      return context.devices.setOwner(
        {
          orgId: auth.organisation.id,
          userId: auth.user.id,
          role: auth.user.role,
        },
        request.params.deviceId,
        request.body.userId,
      );
    },
  );

  typed.post(
    "/api/networks/:networkId/dns/zone/check",
    {
      schema: {
        operationId: "checkDnsZone",
        tags: ["dns"],
        params: paramsNetworkSchema,
        body: z.object({ zone: z.string().min(3).max(200) }).strict(),
        response: { 200: z.object({ zone: z.string(), valid: z.boolean(), error: z.string().nullable() }) },
      },
    },
    async (request) => {
      requireAuth(request);
      try {
        return { zone: normalizeDnsZone(request.body.zone), valid: true, error: null };
      } catch (error) {
        return {
          zone: request.body.zone,
          valid: false,
          error: error instanceof Error ? error.message : "invalid zone",
        };
      }
    },
  );

  typed.post(
    "/api/networks/:networkId/dns/repush",
    {
      schema: {
        operationId: "repushMagicDns",
        tags: ["dns"],
        params: paramsNetworkSchema,
        response: { 200: okSchema },
      },
    },
    async (request) => {
      const auth = requireRole(request, ["admin"]);
      await context.networks.requireNetwork(auth.organisation.id, request.params.networkId);
      await pushNetworkDevices(
        context.db,
        context.push,
        request.params.networkId,
        "magic dns repush",
      );
      return { status: "ok" as const };
    },
  );
}
