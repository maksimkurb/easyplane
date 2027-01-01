import { z } from "zod";

import { CLIENT_FEATURES, type ClientFeature } from "../domain/client-features.js";
import { DERP_BLOCKER_CODES, MAX_DERP_URLS } from "../domain/derp.js";

export const roleSchema = z.enum(["admin", "member", "viewer"]);
/**
 * Inline enums (no shared constant): zod-to-openapi + orval otherwise emit the
 * same named enum into one file twice when it is used by two object schemas.
 */
const accessModeEnum = () => z.enum(["shared_secret", "credentials"]);
const deviceRoleEnum = () => z.enum(["anchor", "member"]);
export const accessModeSchema = accessModeEnum();
export const deviceRoleSchema = deviceRoleEnum();
export const deviceStateSchema = z.enum(["pending", "approved", "blocked"]);
export const syncStateSchema = z.enum([
  "not-applicable",
  "in-sync",
  "stale",
  "error",
]);
export const onlineStateSchema = z.enum(["online", "offline"]);

export const userSchema = z.object({
  id: z.string(),
  email: z.string(),
  displayName: z.string(),
  role: roleSchema,
  groups: z.array(z.string()),
  bootstrap: z.boolean(),
  lastLoginAt: z.string().nullable(),
});

export const orgSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
});

/** One entry per client feature (see `domain/client-features.ts`). */
const deviceCapabilitiesSchema = z.array(
  z.object({
    feature: z.enum(CLIENT_FEATURES),
    /** `unknown` (version not reported) is never treated as supported. */
    status: z.enum(["supported", "unsupported", "unknown"]),
    requiredVersion: z.string(),
    reason: z
      .enum([
        "version_too_old",
        "version_unknown",
        "capability_missing",
        "capability_unknown",
        "os_unsupported",
      ])
      .nullable(),
  }),
);

const networkCapabilitiesSchema = z.array(
  z.object({
    feature: z.enum(CLIENT_FEATURES),
    available: z.boolean(),
    requiredVersion: z.string(),
    /** Approved devices that do not support it, with their reported version. */
    blockedBy: z.array(
      z.object({
        deviceId: z.string(),
        hostname: z.string(),
        version: z.string(),
        status: z.enum(["unsupported", "unknown"]),
      }),
    ),
  }),
);

export const networkDerpSchema = z.object({
  enabled: z.boolean(),
  urls: z.array(z.string()),
  /** Servers of this deployment, used when DERP is enabled without URLs. */
  suggestedUrls: z.array(z.string()),
  /** Why DERP cannot be switched on now; empty means it can. */
  blockers: z.array(
    z.object({
      code: z.enum(DERP_BLOCKER_CODES),
      deviceId: z.string().nullable(),
      subject: z.string().nullable(),
      version: z.string().nullable(),
    }),
  ),
});

export const networkCountsSchema = z.object({
  pending: z.number().int(),
  approved: z.number().int(),
  blocked: z.number().int(),
  /** Pending subnet and exit-node requests awaiting an admin decision. */
  pendingRoutes: z.number().int(),
  /** Active client-side deviations awaiting a keep/revert decision. */
  deviations: z.number().int(),
});

const compressionAlgoSchema = z.enum(["none", "zstd"]);

/** Complete EasyTier settings that can be a network default or overridden. */
export const networkSettingsSchema = z.object({
  /** TUN MTU; EasyTier's build default is 1380. */
  mtu: z.number().int().min(576).max(9000),
  latencyFirst: z.boolean(),
  p2pOnly: z.boolean(),
  disableP2p: z.boolean(),
  relayData: z.boolean(),
  dataCompressAlgo: compressionAlgoSchema,
  noTun: z.boolean(),
  proxyForwardBySystem: z.boolean(),
});

/** Network default update; `null` clears an explicit default. */
export const networkSettingsPatchSchema = z.object({
  mtu: z.number().int().min(576).max(9000).nullable().optional(),
  latencyFirst: z.boolean().nullable().optional(),
  p2pOnly: z.boolean().nullable().optional(),
  disableP2p: z.boolean().nullable().optional(),
  relayData: z.boolean().nullable().optional(),
  dataCompressAlgo: compressionAlgoSchema.nullable().optional(),
  noTun: z.boolean().nullable().optional(),
  proxyForwardBySystem: z.boolean().nullable().optional(),
});

/** Per-device overrides; absent means "same as the network". */
export const networkOverridesSchema = z.object({
  mtu: z.number().int().min(576).max(9000).optional(),
  latencyFirst: z.boolean().optional(),
  p2pOnly: z.boolean().optional(),
  disableP2p: z.boolean().optional(),
  relayData: z.boolean().optional(),
  dataCompressAlgo: compressionAlgoSchema.optional(),
  noTun: z.boolean().optional(),
  proxyForwardBySystem: z.boolean().optional(),
});

const ipv4Schema = z
  .string()
  .regex(/^\d{1,3}(\.\d{1,3}){3}$/, "must be an IPv4 address");
const portSchema = z.number().int().min(1).max(65535);

export const portForwardSchema = z.object({
  proto: z.enum(["tcp", "udp"]),
  bindIp: ipv4Schema,
  bindPort: portSchema,
  dstIp: ipv4Schema,
  dstPort: portSchema,
  /** Sent as the forward's comment to clients that support it. */
  label: z.string().nullable(),
});

export const deviceNetworkSettingsSchema = z.object({
  revision: z.number().int().nullable(),
  network: networkSettingsSchema,
  effective: networkSettingsSchema,
  overrides: networkOverridesSchema,
  portForwards: z.array(portForwardSchema),
  socks5: z.object({ enabled: z.boolean(), port: z.number().int().nullable() }),
  /** Fields this EasyTier build can apply and report back. */
  supported: z.object(
    Object.fromEntries(CLIENT_FEATURES.map((feature) => [feature, z.boolean()])) as Record<
      ClientFeature,
      z.ZodBoolean
    >,
  ),
  connection: z.object({
    isHub: z.boolean(),
    listenPort: z.number().int().nullable(),
    protocols: z.array(z.string()),
    listeners: z.array(z.string()),
    advertisedEndpoints: z.array(z.string()),
  }),
});

export const updateDeviceNetworkSchema = z
  .object({
    settings: networkSettingsSchema,
    portForwards: z.array(z.object({
      proto: z.enum(["tcp", "udp"]),
      bindIp: ipv4Schema,
      bindPort: portSchema,
      dstIp: ipv4Schema,
      dstPort: portSchema,
      label: z.string().trim().min(1).max(80).optional(),
    })).max(64).optional(),
    socks5: z
      .object({ enabled: z.boolean(), port: z.number().int().min(1).max(65535).nullable() })
      .optional(),
    note: z.string().max(500).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.settings.p2pOnly && value.settings.disableP2p) {
      ctx.addIssue({
        code: "custom",
        message: "direct-only connections and relay-only cannot both be on",
        path: ["settings", "disableP2p"],
      });
    }
    if (value.socks5?.enabled && value.socks5.port === null) {
      ctx.addIssue({
        code: "custom",
        message: "SOCKS5 needs a port",
        path: ["socks5", "port"],
      });
    }
  });

export const networkRendezvousSchema = z.object({
  configured: z.boolean(),
  useBundled: z.boolean(),
  secretMatches: z.boolean().nullable(),
  endpoints: z.array(z.string()),
  relayData: z.boolean(),
  privateMode: z.boolean(),
  networkName: z.string().nullable(),
});

export const networkPeerPlanSchema = z.object({
  hubEndpoints: z.number().int(),
  rawPeers: z.number().int(),
  rendezvousEndpoints: z.number().int(),
  hasPeerEndpoint: z.boolean(),
});

export const rendezvousSchema = z.object({
  configured: z.boolean(),
  endpoints: z.array(z.string()),
  relayData: z.boolean(),
  privateMode: z.boolean(),
  networkName: z.string().nullable(),
  /** Whether the panel can verify a network secret against the node's. */
  secretComparisonAvailable: z.boolean(),
});

export const networkAccessSchema = z.object({
  mode: accessModeEnum(),
  anchors: z.number().int(),
  onlineAnchors: z.number().int(),
  members: z.number().int(),
  activeCredentials: z.number().int(),
  expiringCredentials: z.number().int(),
  warnings: z.array(
    z.enum([
      "no_anchor",
      "no_anchor_online",
      "only_one_anchor",
      "no_members",
      "rendezvous_needs_anchor",
      "credentials_expiring",
    ]),
  ),
});

export const credentialSchema = z.object({
  id: z.string(),
  networkId: z.string(),
  deviceId: z.string(),
  credentialId: z.string(),
  publicKey: z.string(),
  groups: z.array(z.string()),
  allowRelay: z.boolean(),
  allowedProxyCidrs: z.array(z.string()),
  reusable: z.boolean(),
  expiry: z.string(),
  status: z.enum(["active", "revoked", "expired"]),
  revocationReason: z.string(),
  revokedAt: z.string().nullable(),
  createdAt: z.string(),
});

export const networkSchema = z.object({
  id: z.string(),
  name: z.string(),
  networkName: z.string(),
  ipv4Cidr: z.string(),
  defaultConfig: z.record(z.string(), z.unknown()),
  magicDnsEnabled: z.boolean(),
  magicDnsZone: z.string(),
  policyVersion: z.number().int(),
  policyMode: z.enum(["open", "rules", "json"]),
  useRendezvous: z.boolean(),
  p2pOnly: z.boolean(),
  /** Fewer drops on a lossy link; devices older than 2.7.1 stay as they are. */
  steadyConnection: z.boolean(),
  capabilities: networkCapabilitiesSchema,
  derp: networkDerpSchema,
  /** Effective network defaults for the inheritable EasyTier settings. */
  networkSettings: networkSettingsSchema,
  access: networkAccessSchema,
  rendezvous: networkRendezvousSchema,
  peerPlan: networkPeerPlanSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
  deviceCounts: networkCountsSchema,
});

export const inviteSchema = z.object({
  id: z.string(),
  networkId: z.string(),
  label: z.string(),
  role: deviceRoleEnum(),
  createdAt: z.string(),
  expiresAt: z.string().nullable(),
  maxUses: z.number().int().nullable(),
  uses: z.number().int(),
  reusable: z.boolean(),
  remainingUses: z.number().int().nullable(),
  status: z.enum(["active", "expired", "exhausted", "revoked"]),
  revokedAt: z.string().nullable(),
  lastUsedAt: z.string().nullable(),
});

export const deviceSchema = z.object({
  id: z.string(),
  networkId: z.string(),
  networkName: z.string(),
  state: deviceStateSchema,
  online: onlineStateSchema,
  sync: syncStateSchema,
  label: z.string(),
  machineId: z.string(),
  hostname: z.string(),
  dnsName: z.string().nullable(),
  magicDnsName: z.string().nullable(),
  magicDnsZone: z.string(),
  magicDnsEnabled: z.boolean(),
  easytierVersion: z.string(),
  /** Version-dependent features of this client build. */
  capabilities: deviceCapabilitiesSchema,
  os: z.object({
    type: z.string(),
    version: z.string(),
    distribution: z.string(),
  }),
  sourceIp: z.string(),
  virtualIpv4: z.string().nullable(),
  inviteId: z.string().nullable(),
  ownerUserId: z.string().nullable(),
  /** The owner's name, for people who may not list the accounts. */
  ownerName: z.string().nullable(),
  /**
   * Connected to the panel but refused by the network: it uses a DERP server,
   * which this EasyTier version does not support.
   */
  keptOut: z.boolean(),
  /** Short human note about the device; null when unset. */
  description: z.string().nullable(),
  advertisedEndpoints: z.array(z.string()),
  listenPort: z.number().int().nullable(),
  externalPort: z.number().int().nullable(),
  publicIps: z.array(z.string()),
  isHub: z.boolean(),
  /** UDP port of this hub's WireGuard portal (null = portal disabled). */
  wgListenPort: z.number().int().nullable(),
  /** WireGuard portal clients served by this hub. */
  wireguardClientCount: z.number().int(),
  /**
   * Detected WireGuard portal generation: `per-client` (EasyTier >= 2.7.0),
   * `legacy` (2.6.x, one shared config) or `unknown` (version unparseable).
   */
  wgPortalMode: z.enum(["per-client", "legacy", "unknown"]),
  /** Last known portal state of a hub. */
  wgPortalState: z
    .enum(["disabled", "starting", "running", "unsupported", "error"])
    .describe("WireGuard portal lifecycle state as last observed by the panel"),
  /** Plain-language portal problem; never contains a key or client config. */
  wgPortalError: z.string().nullable(),
  /** Legacy (< 2.7.0) portal address pool (`client_cidr`), when configured. */
  wgLegacyClientCidr: z.string().nullable(),
  /** Why the client keeps reporting a config different from the desired one. */
  driftReason: z.string().nullable(),
  /** Consecutive pushes that did not converge (backoff counter). */
  driftAttempts: z.number().int(),
  /** The panel will not repush before this time (exponential backoff). */
  driftRetryAt: z.string().nullable(),
  role: deviceRoleEnum(),
  effectiveRole: deviceRoleEnum(),
  knowsSecret: z.boolean(),
  accessMode: accessModeEnum(),
  credential: credentialSchema.nullable(),
  tags: z.array(z.string()),
  /** Exit-node badge: advertised-and-pending vs approved. */
  exitNode: z.enum(["none", "proposed", "approved"]),
  /** Device used as this device's internet exit, or null. */
  exitNodeDeviceId: z.string().nullable(),
  /** LAN games on this device are visible to the network (Windows only). */
  lanGames: z.boolean(),
  /** Client's instance file is read-only (the panel cannot read/change it). */
  configManagedLocally: z.boolean(),
  reportedState: z.record(z.string(), z.unknown()),
  reportedStateAt: z.string().nullable(),
  desiredRevision: z.number().int().nullable(),
  appliedRevision: z.number().int().nullable(),
  policyVersion: z.number().int(),
  appliedAt: z.string().nullable(),
  lastPushAt: z.string().nullable(),
  lastPushError: z.string().nullable(),
  /** Why EasyTier stopped this network on the device; null while it runs. */
  instanceError: z.string().nullable(),
  lastSeenAt: z.string().nullable(),
  approvedAt: z.string().nullable(),
  blockedAt: z.string().nullable(),
  createdAt: z.string(),
});

export const networkPeerSchema = z.object({
  id: z.string(),
  networkId: z.string(),
  position: z.number().int(),
  kind: z.enum(["device", "external"]),
  url: z.string().nullable(),
  deviceId: z.string().nullable(),
  deviceHostname: z.string().nullable(),
  deviceDnsName: z.string().nullable(),
  deviceMachineId: z.string().nullable(),
  deviceState: deviceStateSchema.nullable(),
  deviceIsHub: z.boolean(),
  endpoints: z.array(z.string()),
  suggestedDeviceId: z.string().nullable(),
  suggestedDeviceHostname: z.string().nullable(),
  createdAt: z.string(),
});

export const networkPeersSchema = z.object({
  peers: z.array(networkPeerSchema),
});

export const createNetworkPeerSchema = z
  .object({
    /** Device-backed entry: every approved hub endpoint is dialled. */
    deviceId: z.string().uuid().optional(),
    /** Raw external URL, pushed verbatim to every other device. */
    url: z.string().min(1).max(512).optional(),
    /** Optional link on a raw URL: skip it for this device. */
    linkedDeviceId: z.string().uuid().optional(),
  })
  .strict()
  .refine(
    (value) => (value.url === undefined) !== (value.deviceId === undefined),
    "provide exactly one of deviceId or url",
  )
  .refine(
    (value) => value.linkedDeviceId === undefined || value.url !== undefined,
    "linkedDeviceId is only valid together with url",
  );

export const linkNetworkPeerSchema = z
  .object({ deviceId: z.string().uuid() })
  .strict();

export const updateDeviceEndpointsSchema = z
  .object({ endpoints: z.array(z.string().min(1).max(512)).max(16) })
  .strict();

export const updateDeviceDescriptionSchema = z
  .object({
    /**
     * Short note; `null` clears it. The server trims the text and collapses
     * newlines/spaces into one paragraph. The cap matches the column contract
     * (DEVICE_DESCRIPTION_MAX_LENGTH); the service checks the normalized text
     * as well, so a caller bypassing this schema still cannot store more.
     */
    description: z.string().max(280).nullable(),
  })
  .strict();

export const updateDeviceHubSchema = z
  .object({
    isHub: z.boolean(),
    /** Port EasyTier binds; null/omitted leaves it unchanged. */
    listenPort: z.number().int().min(1).max(65535).nullable().optional(),
    /** Port peers dial; null means "same as the listen port". */
    externalPort: z.number().int().min(1).max(65535).nullable().optional(),
    /** Extra advertised addresses (the existing endpoint validation). */
    endpoints: z.array(z.string().min(1).max(512)).max(16).optional(),
  })
  .strict();

export const revisionSchema = z.object({
  id: z.string(),
  deviceId: z.string(),
  revision: z.number().int(),
  config: z.record(z.string(), z.unknown()),
  note: z.string(),
  source: z.enum(["approval", "manual", "rollback", "policy", "settings", "system"]),
  policyVersion: z.number().int().nullable(),
  rollbackOfRevision: z.number().int().nullable(),
  /** Secret-free effective snapshot; null on pre-snapshot revisions. */
  snapshot: z.record(z.string(), z.unknown()).nullable(),
  createdBy: z.string().nullable(),
  createdByEmail: z.string().nullable(),
  createdAt: z.string(),
});

export const auditSchema = z.object({
  id: z.string(),
  actorUserId: z.string().nullable(),
  actorType: z.string(),
  action: z.string(),
  targetType: z.string(),
  targetId: z.string(),
  metadata: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
});

export const errorSchema = z.object({
  error: z.string(),
  code: z.string(),
});

export const okSchema = z.object({
  status: z.literal("ok"),
});

export const appConfigSchema = z.object({
  orgName: z.string(),
  publicUrl: z.string().nullable(),
  publicConfigServerUrl: z.string().nullable(),
  bootstrapAvailable: z.boolean(),
  providers: z.array(
    z.object({ id: z.string(), label: z.string(), issuer: z.string() }),
  ),
});

export const loginProvidersSchema = z.object({
  providers: z.array(z.object({ id: z.string(), label: z.string() })),
});

export const meSchema = z.object({
  user: userSchema,
  organisation: orgSchema,
  csrfToken: z.string(),
  providers: z.array(z.object({ id: z.string(), label: z.string() })),
});

export const pushResultSchema = z.object({
  status: z.string(),
  revision: z.number().int().optional(),
  reason: z.string().optional(),
});

export const healthSchema = z.object({
  status: z.enum(["ok", "degraded"]),
  version: z.string(),
  uptimeSeconds: z.number(),
  database: z.enum(["ok", "down"]),
  clients: z.number().int(),
});

export const patchNetworkSchema = z
  .object({
    name: z.string().min(1).max(120).optional(),
    ipv4Cidr: z.string().min(1).max(32).optional(),
    magicDnsEnabled: z.boolean().optional(),
    magicDnsZone: z.string().min(3).max(200).optional(),
    /** Dial the bundled rendezvous node from every device in this network. */
    useRendezvous: z.boolean().optional(),
    /** DERP servers; enabling is refused while `derp.blockers` is not empty. */
    derp: z
      .object({
        enabled: z.boolean().optional(),
        urls: z.array(z.string().min(1).max(512)).max(MAX_DERP_URLS).optional(),
      })
      .strict()
      .optional(),
    /** Push `p2p_only` to every device (advanced; disables relay fallback). */
    p2pOnly: z.boolean().optional(),
    /** Fewer drops on a lossy link, for more traffic. */
    steadyConnection: z.boolean().optional(),
    /** Inheritable EasyTier settings; existing devices follow unless overridden. */
    networkSettings: networkSettingsPatchSchema.optional(),
  })
  .strict();

export const createNetworkSchema = z
  .object({
    name: z.string().min(1).max(120),
    ipv4Cidr: z.string().min(8).max(32).optional(),
    defaultConfig: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export const createInviteSchema = z
  .object({
    label: z.string().max(120).optional(),
    /** Role the enrolled device gets in a credentials network. */
    role: deviceRoleEnum().optional(),
    expiresInHours: z.number().int().min(1).max(8760).nullable().optional(),
    maxUses: z.number().int().min(1).max(10_000).nullable().optional(),
  })
  .strict();

export const createInviteResponseSchema = z.object({
  invite: inviteSchema,
  token: z.string(),
});

export const approveDeviceSchema = z
  .object({ virtualIpv4: z.string().optional() })
  .strict();

/** Body for block/delete: an anchor knows the secret, so removal is explicit. */
export const acknowledgeAnchorRiskSchema = z
  .object({ acknowledgeAnchorRisk: z.boolean().optional() })
  .strict()
  // Fastify validates an absent body as `null`; allow it so block/delete keep
  // working without a body (the acknowledgement is opt-in).
  .nullable();

export const accessModePreviewSchema = z
  .object({
    mode: accessModeEnum(),
    /** Devices that keep (credentials) or gain the secret. */
    anchorDeviceIds: z.array(z.string().uuid()).max(1000).optional(),
  })
  .strict();

export const switchAccessModeSchema = z
  .object({
    mode: accessModeEnum(),
    anchorDeviceIds: z.array(z.string().uuid()).max(1000).optional(),
    /** Required for credentials -> shared_secret (blast radius). */
    acknowledge: z.boolean().optional(),
  })
  .strict();

export const accessModePlanSchema = z.object({
  mode: accessModeEnum(),
  targetMode: accessModeEnum(),
  anchors: z.array(z.object({ deviceId: z.string(), hostname: z.string() })),
  members: z.array(
    z.object({
      deviceId: z.string(),
      hostname: z.string(),
      hasCredential: z.boolean(),
    }),
  ),
  pendingDevices: z.array(
    z.object({
      deviceId: z.string(),
      hostname: z.string(),
      role: deviceRoleEnum(),
    }),
  ),
  revokeCredentials: z.number().int(),
  gainSecret: z.number().int(),
  loseSecret: z.number().int(),
  warnings: z.array(z.string()),
  changes: z.boolean(),
});

export const switchAccessModeResponseSchema = z.object({
  network: networkSchema,
  plan: accessModePlanSchema,
});

export const setDeviceRoleSchema = z
  .object({
    role: deviceRoleEnum(),
    /** Accept that a demoted anchor still knows the secret. */
    acknowledge: z.boolean().optional(),
  })
  .strict();

export const setDeviceRoleResponseSchema = z.object({
  device: deviceSchema,
  /** True when anchor -> member requires a network secret rotation. */
  needsSecretRotation: z.boolean(),
});

export const rotateNetworkSecretResponseSchema = z.object({
  secret: z.string(),
  /** Credentials survive a rotation; members do not need to re-enrol. */
  credentialsSurvive: z.boolean().optional(),
  /** The bundled rendezvous node must use the same secret. */
  rendezvousNote: z.string().optional(),
});

export const exitNodeTargetSchema = z.object({
  deviceId: z.string(),
  hostname: z.string(),
  ipv4: z.string().nullable(),
  eligible: z.boolean(),
});

export const deviceExitNodeOptionsSchema = z.object({
  selected: exitNodeTargetSchema.nullable(),
  targets: z.array(exitNodeTargetSchema),
});

export const updateDeviceExitNodeSchema = z
  .object({
    /** Target device id, or null to stop using an internet exit. */
    deviceId: z.string().uuid().nullable(),
  })
  .strict();

export const deviationSchema = z.object({
  id: z.string(),
  deviceId: z.string(),
  field: z.string(),
  baseRevision: z.number().int(),
  panelValue: z.unknown(),
  clientValue: z.unknown(),
  origin: z.enum(["client", "baseline"]),
  firstSeenAt: z.string(),
  lastSeenAt: z.string(),
});

export const deviationsSchema = z.array(deviationSchema);

export const createRevisionSchema = z
  .object({
    config: z.record(z.string(), z.unknown()),
    note: z.string().max(500).optional(),
  })
  .strict();

export const createRevisionResponseSchema = z.object({
  revision: revisionSchema,
  device: deviceSchema,
});

export const paramsIdSchema = z.object({ id: z.string().uuid() });
export const paramsNetworkSchema = z.object({ networkId: z.string().uuid() });
export const paramsDeviceSchema = z.object({ deviceId: z.string().uuid() });
export const paramsInviteSchema = z.object({ inviteId: z.string().uuid() });
export const paramsPeerSchema = z.object({
  networkId: z.string().uuid(),
  peerId: z.string().uuid(),
});
export const paramsRevisionSchema = z.object({
  deviceId: z.string().uuid(),
  revision: z.coerce.number().int().positive(),
});
export const paramsProviderSchema = z.object({ provider: z.string().min(1) });
export const paramsRouteSchema = z.object({ routeId: z.string().uuid() });

// ---------------------------------------------------------------------------
// M2: policy, MagicDNS, tags and routes
// ---------------------------------------------------------------------------

export const policyModeSchema = z.enum(["open", "rules", "json"]);

export const policyChainConfigSchema = z.object({
  default: z.enum(["allow", "block"]),
  enabled: z.boolean(),
  name: z.string().optional(),
});

export const policySummarySchema = z.object({
  statements: z.number().int(),
  tags: z.array(z.string()),
  groups: z.array(z.string()),
  hosts: z.array(z.string()),
  subnets: z.array(z.string()),
  strictTags: z.boolean(),
  strictGroups: z.boolean(),
  mode: policyModeSchema,
  chains: z.object({
    inbound: policyChainConfigSchema,
    outbound: policyChainConfigSchema,
    forward: policyChainConfigSchema,
  }),
});

export const policyVersionSchema = z.object({
  id: z.string(),
  networkId: z.string(),
  version: z.number().int(),
  document: z.record(z.string(), z.unknown()),
  note: z.string(),
  createdBy: z.string().nullable(),
  createdAt: z.string(),
  summary: policySummarySchema,
});

export const subjectViewSchema = z.object({
  subject: z.string(),
  kind: z.enum(["any", "members", "device", "tag", "group", "subnet", "host", "cidr"]),
  id: z.string(),
  name: z.string(),
  display: z.string(),
  detail: z.string().optional(),
  deviceCount: z.number().int(),
  peopleCount: z.number().int().optional(),
  readOnly: z.boolean().optional(),
  source: z.enum(["manual", "oidc"]).optional(),
});

export const policyRuleViewSchema = z.object({
  index: z.number().int(),
  name: z.string().nullable(),
  enabled: z.boolean(),
  action: z.enum(["allow", "deny"]),
  protocol: z.string(),
  ports: z.array(z.string()),
  sourcePorts: z.array(z.string()),
  stateful: z.boolean(),
  rateLimit: z.number().int().nullable(),
  burst: z.number().int().nullable(),
  from: z.array(subjectViewSchema),
  to: z.array(subjectViewSchema),
  affectedDeviceCount: z.number().int(),
});

export const policyStateSchema = z.object({
  version: z.number().int(),
  mode: policyModeSchema,
  policy: policyVersionSchema.nullable(),
  /** The active document after the v1 upgrade and collection enrichment. */
  document: z.record(z.string(), z.unknown()).nullable(),
  rules: z.array(policyRuleViewSchema),
  summary: policySummarySchema.nullable(),
  deviceCount: z.number().int(),
});

export const policyTagSchema = z.object({
  id: z.string(),
  name: z.string(),
  subject: z.string(),
  color: z.string(),
  deviceCount: z.number().int(),
  devices: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      hostname: z.string(),
      /** `wireguard` marks a portal client rather than an EasyTier device. */
      kind: z.enum(["device", "wireguard"]).optional(),
    }),
  ),
});

export const policyUserGroupSchema = z.object({
  id: z.string(),
  name: z.string(),
  subject: z.string(),
  source: z.enum(["manual", "oidc"]),
  readOnly: z.boolean(),
  color: z.string(),
  members: z.array(
    z.object({
      email: z.string(),
      displayName: z.string().nullable(),
      inOrganisation: z.boolean(),
    }),
  ),
  peopleCount: z.number().int(),
  deviceCount: z.number().int(),
  devices: z.array(z.object({ id: z.string(), name: z.string() })),
});

export const policySubnetSchema = z.object({
  id: z.string(),
  name: z.string(),
  display: z.string(),
  cidr: z.string(),
  viaDeviceId: z.string().nullable(),
  viaHostname: z.string(),
  routeId: z.string().nullable(),
  approved: z.boolean(),
});

export const policyCatalogSchema = z.object({
  devices: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      hostname: z.string(),
      virtualIpv4: z.string().nullable(),
      state: z.string(),
      tags: z.array(z.string()),
      kind: z.enum(["device", "wireguard"]).optional(),
      /** For the icon; absent for a portal client. */
      os: z
        .object({ type: z.string(), version: z.string(), distribution: z.string() })
        .optional(),
    }),
  ),
  tags: z.array(policyTagSchema),
  userGroups: z.array(policyUserGroupSchema),
  subnets: z.array(policySubnetSchema),
  hosts: z.array(
    z.object({ alias: z.string(), subject: z.string(), value: z.string() }),
  ),
});

export const compiledAclSummarySchema = z.object({
  deviceId: z.string(),
  hostname: z.string(),
  inboundRules: z.number().int(),
  outboundRules: z.number().int(),
  forwardRules: z.number().int(),
  declaredGroups: z.array(z.string()),
  hash: z.string(),
});

export const compiledAclSchema = z.object({
  deviceId: z.string(),
  hostname: z.string(),
  virtualIpv4: z.string().nullable(),
  enabled: z.boolean(),
  policyVersion: z.number().int(),
  mode: policyModeSchema,
  chains: z.array(
    z.object({
      name: z.string(),
      chainType: z.enum(["Inbound", "Outbound", "Forward"]),
      enabled: z.boolean(),
      defaultAction: z.enum(["Allow", "Drop"]),
      rules: z.array(
        z.object({
          name: z.string(),
          description: z.string(),
          priority: z.number().int(),
          enabled: z.boolean(),
          protocol: z.string(),
          ports: z.array(z.string()),
          sourceIps: z.array(z.string()),
          destinationIps: z.array(z.string()),
          sourcePorts: z.array(z.string()),
          action: z.enum(["Allow", "Drop"]),
          rateLimit: z.number().int(),
          burstLimit: z.number().int(),
          stateful: z.boolean(),
          sourceGroups: z.array(z.string()),
          destinationGroups: z.array(z.string()),
        }),
      ),
    }),
  ),
  group: z.object({
    declares: z.array(z.object({ groupName: z.string() })),
    members: z.array(z.string()),
  }),
  hash: z.string(),
});

export const reachabilityTraceSchema = z.object({
  deviceId: z.string(),
  hostname: z.string(),
  chain: z.enum(["Inbound", "Outbound", "Forward"]),
  action: z.string(),
  matchedRule: z.string().nullable(),
  byDefault: z.boolean(),
});

export const reachabilitySchema = z.object({
  allowed: z.boolean(),
  egress: z.object({
    action: z.string(),
    matchedRule: z.string().nullable(),
  }),
  ingress: z.object({
    action: z.string(),
    matchedRule: z.string().nullable(),
  }),
  explanation: z.array(z.string()),
  /** Best-effort per-hop trace; limits are documented in POLICY.md. */
  trace: z.array(reachabilityTraceSchema),
  decidedBy: z
    .object({ deviceId: z.string(), hostname: z.string(), chain: z.string() })
    .nullable(),
  srcIp: z.string(),
  dstIp: z.string(),
});

export const previewSchema = z.object({
  warnings: z.array(z.string()),
  devices: z.array(compiledAclSummarySchema),
  reachability: reachabilitySchema,
});

const accessPartySchema = z.object({
  /** `device:<id>` or `lan:<router id>:<cidr>`. */
  key: z.string(),
  kind: z.enum(["device", "lan"]),
  deviceId: z.string(),
  name: z.string(),
  cidr: z.string().nullable(),
});

const accessLevelSchema = z.enum(["full", "partly", "none"]);

export const accessChangeSchema = z.object({
  source: accessPartySchema,
  target: accessPartySchema,
  before: accessLevelSchema,
  after: accessLevelSchema,
  /** Something that works now would stop working. */
  lost: z.boolean(),
});

const accessResourceSettingSchema = z.object({
  who: z.union([z.enum(["members", "everyone"]), z.array(z.string())]),
  services: z
    .array(z.object({ protocol: z.enum(["tcp", "udp"]), ports: z.array(z.string()) }))
    .optional(),
});

export const networkAccessListSchema = z.object({
  version: z.number().int(),
  mode: policyModeSchema,
  enforced: z.boolean(),
  configured: z.boolean(),
  automaticRule: z.boolean(),
  access: z.object({
    guests: z.array(z.string()),
    default: z.enum(["members", "none"]),
    /** Hosts of a home LAN may open what is open to everybody. */
    homes: z.boolean().optional(),
    resources: z.record(z.string(), accessResourceSettingSchema),
  }),
  guestDeviceIds: z.array(z.string()),
  resources: z.array(
    accessPartySchema.extend({
      setting: accessResourceSettingSchema,
      explicit: z.boolean(),
      rules: z.array(
        z.object({
          index: z.number().int(),
          name: z.string().nullable(),
          action: z.enum(["allow", "deny"]),
        }),
      ),
    }),
  ),
  reach: z.array(
    z.object({
      deviceId: z.string(),
      full: z.array(z.string()),
      partly: z.array(z.string()),
    }),
  ),
  /** The list as ordinary rules, in the shape of `document.rules`. */
  rules: z.array(
    z.object({
      name: z.string().optional(),
      enabled: z.boolean(),
      action: z.enum(["allow", "deny"]),
      from: z.array(z.string()),
      to: z.array(z.string()),
      protocol: z.enum(["any", "tcp", "udp", "icmp", "icmpv6"]),
      ports: z.array(z.string()),
      sourcePorts: z.array(z.string()),
      stateful: z.boolean(),
    }),
  ),
  /** People who own a device of this network, for `user:<id>` references. */
  people: z.array(z.object({ id: z.string(), name: z.string() })),
  /** Where tags and people groups are used, across the organisation. */
  groupUses: z.array(
    z.object({
      ref: z.string(),
      places: z.array(
        z.object({
          networkId: z.string(),
          networkName: z.string(),
          kind: z.enum(["resource", "guests", "rule"]),
          target: z.string(),
        }),
      ),
    }),
  ),
});

/** Either a parsed document or HuJSON text, validated by the policy module. */
export const savePolicySchema = z
  .object({
    document: z.record(z.string(), z.unknown()).optional(),
    /** HuJSON/JSON text; comments and trailing commas are allowed. */
    text: z.string().min(1).max(1_000_000).optional(),
    note: z.string().max(500).optional(),
    /** Optional explicit mode; defaults to the document's mode. */
    mode: policyModeSchema.optional(),
    /** Refuse the save (409 `policy_conflict`) when a newer version exists. */
    expectedVersion: z.number().int().min(0).optional(),
  })
  .strict()
  .refine(
    (value) => (value.document === undefined) !== (value.text === undefined),
    "provide exactly one of document or text",
  );

export const savePolicyTextSchema = z
  .object({
    /** HuJSON/JSON text; comments and trailing commas allowed. */
    text: z.string().min(1).max(1_000_000),
    note: z.string().max(500).optional(),
  })
  .strict();

export const previewInputSchema = z
  .object({
    document: z.record(z.string(), z.unknown()).optional(),
    /** HuJSON text of an unsaved document (advanced editor). */
    text: z.string().min(1).max(1_000_000).optional(),
    srcDeviceId: z.string().uuid().optional(),
    /** Raw source IP or CIDR, for a host that is not an EasyPlane device. */
    srcIp: z.string().min(1).max(64).optional(),
    dstDeviceId: z.string().uuid().optional(),
    dstCidr: z.string().max(64).optional(),
    port: z.number().int().min(1).max(65535).optional(),
    protocol: z.enum(["tcp", "udp", "icmp", "icmpv6"]).default("tcp"),
  })
  .strict()
  .refine(
    (value) => (value.srcDeviceId === undefined) !== (value.srcIp === undefined),
    "provide exactly one of srcDeviceId or srcIp",
  );

export const testReachabilitySchema = z
  .object({
    srcDeviceId: z.string().uuid().optional(),
    srcIp: z.string().min(1).max(64).optional(),
    dstDeviceId: z.string().uuid().optional(),
    dstCidr: z.string().max(64).optional(),
    port: z.number().int().min(1).max(65535).optional(),
    protocol: z.enum(["tcp", "udp", "icmp", "icmpv6"]).default("tcp"),
  })
  .strict()
  .refine(
    (value) => (value.srcDeviceId === undefined) !== (value.srcIp === undefined),
    "provide exactly one of srcDeviceId or srcIp",
  );

export const policyModeInputSchema = z
  .object({ mode: policyModeSchema })
  .strict();

export const createUserGroupSchema = z
  .object({
    name: z.string().min(1).max(64),
    members: z.array(z.string().min(1).max(253)).max(2_000).optional(),
    source: z.enum(["manual", "oidc"]).optional(),
  })
  .strict();

export const userGroupMemberSchema = z
  .object({ email: z.string().min(3).max(253) })
  .strict();

export const assignTagSchema = z
  .object({ deviceIds: z.array(z.string().uuid()).max(10_000) })
  .strict();

export const dnsNameSchema = z.object({
  deviceId: z.string(),
  hostname: z.string(),
  zone: z.string(),
  fqdn: z.string(),
  ipv4: z.string().nullable(),
  state: deviceStateSchema,
  reportedHostname: z.string(),
  renamed: z.boolean(),
});

export const dnsRecordSchema = z.object({
  id: z.string(),
  name: z.string(),
  fqdn: z.string(),
  deviceId: z.string(),
  deviceName: z.string(),
  /** Address in the device's home network; null: the device itself. */
  address: z.string().nullable(),
  /** What the name resolves to. */
  ipv4: z.string().nullable(),
  /** Only `active` names are sent to the devices. */
  state: z.enum(["active", "lan_closed", "device_inactive"]),
});

export const saveDnsRecordSchema = z
  .object({
    name: z.string().min(1).max(63),
    deviceId: z.string().uuid(),
    address: z.string().min(7).max(15).nullable().optional(),
  })
  .strict();

export const paramsDnsRecordSchema = paramsNetworkSchema.extend({
  recordId: z.string().uuid(),
});

export const renameDeviceSchema = z
  .object({ dnsName: z.string().min(1).max(63) })
  .strict();

export const deviceTagsSchema = z
  .object({ tags: z.array(z.string().min(1).max(120)).max(64) })
  .strict();

export const tagSchema = z.object({
  id: z.string(),
  name: z.string(),
  subject: z.string(),
  color: z.string(),
  deviceCount: z.number().int(),
  devices: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      hostname: z.string(),
      kind: z.enum(["device", "wireguard"]).optional(),
    }),
  ),
});

export const createTagSchema = z
  .object({
    name: z.string().min(1).max(120),
    color: z.string().max(32).optional(),
  })
  .strict();

export const routeKindSchema = z.enum(["subnet", "exit_node"]);
export const routeStateSchema = z.enum(["pending", "approved", "rejected"]);

export const deviceRouteSchema = z.object({
  id: z.string(),
  networkId: z.string(),
  deviceId: z.string(),
  deviceHostname: z.string(),
  kind: routeKindSchema,
  cidr: z.string(),
  state: routeStateSchema,
  /** `panel` = requested by a user; `device_declared` = advertised by the device. */
  source: z.enum(["panel", "device_declared"]),
  note: z.string(),
  /** Last report that showed a declared route in the device's own config. */
  lastDeclaredAt: z.string().nullable(),
  /** Declared route still inside the advertised window (5 min). */
  advertised: z.boolean(),
  requestedBy: z.string().nullable(),
  decidedBy: z.string().nullable(),
  decidedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const reportedInstanceSchema = z.object({
  instanceId: z.string(),
  networkName: z.string(),
  hostname: z.string(),
  proxyCidrs: z.array(z.string()),
  exitNode: z.boolean(),
  unmanaged: z.boolean(),
  removable: z.boolean(),
});

export const peerObservationSchema = z.object({
  ipv4: z.string(),
  hostname: z.string(),
  proxyCidrs: z.array(z.string()),
  deviceId: z.string().optional(),
});

export const routeReportSchema = z.object({
  approvedCidrs: z.array(z.string()),
  /** Device-declared CIDRs (pending or approved); not unapproved drift. */
  declaredCidrs: z.array(z.string()).default([]),
  /** Proxy CIDRs the device's own instance is configured with. */
  configuredCidrs: z.array(z.string()),
  /** CIDRs peers advertise for this device. */
  observedCidrs: z.array(z.string()),
  unapprovedCidrs: z.array(z.string()),
  unapprovedObservedCidrs: z.array(z.string()),
  missingCidrs: z.array(z.string()),
  reportedExitNode: z.boolean(),
  unmanagedInstances: z.array(reportedInstanceSchema),
  /** Peers advertising routes that are not known devices. */
  unknownPeers: z.array(peerObservationSchema),
});

export const routeReportEntrySchema = z.object({
  deviceId: z.string(),
  deviceHostname: z.string(),
  report: routeReportSchema.nullable(),
  collectedAt: z.string().nullable(),
});

export const routeListSchema = z.object({
  routes: z.array(deviceRouteSchema),
  reports: z.array(routeReportEntrySchema),
});

/** Who sees the home networks (approved subnets) shared in a network. */
export const lanAccessSchema = z.object({
  /** False once, for networks older than "visible to everyone by default". */
  asked: z.boolean(),
  devices: z.array(
    z.object({
      deviceId: z.string(),
      name: z.string(),
      receives: z.boolean(),
      /** One of its own LANs has the same addresses as a shared home network. */
      sameAddresses: z.boolean(),
      /** Shared home networks that are not routed to it for that reason. */
      withheld: z.array(z.string()),
      /** Private interface addresses it last reported; empty when unknown. */
      lanAddresses: z.array(z.string()),
    }),
  ),
});

export const answerLanAccessSchema = z
  .object({ deviceIds: z.array(z.uuid()).max(1000) })
  .strict();

export const requestRouteSchema = z
  .object({
    kind: routeKindSchema,
    cidr: z.string().max(32).optional(),
    note: z.string().max(500).optional(),
  })
  .strict();

export const decideRouteSchema = z
  .object({
    state: z.enum(["approved", "rejected"]),
    note: z.string().max(500).optional(),
  })
  .strict();

// ---------------------------------------------------------------------------
// WireGuard portal clients
// ---------------------------------------------------------------------------

export const wireguardClientStateSchema = z.enum([
  "online",
  "connecting",
  "offline",
  "error",
  "unknown",
]);

export const wireguardClientSchema = z.object({
  id: z.string(),
  networkId: z.string(),
  hubDeviceId: z.string(),
  hubHostname: z.string(),
  name: z.string(),
  virtualIpv4: z.string(),
  tags: z.array(z.string()),
  ownerUserId: z.string().nullable(),
  /** Last `GetVpnPortalInfo` state (`unknown` before the first probe). */
  state: wireguardClientStateSchema,
  /** Underlay address the WireGuard handshake came from. */
  endpoint: z.string().nullable(),
  tunnelIp: z.string().nullable(),
  peerId: z.number().int().nullable(),
  error: z.string().nullable(),
  statusAt: z.string().nullable(),
  createdAt: z.string(),
});

export const createWireguardClientSchema = z
  .object({
    name: z.string().min(1).max(63),
    tags: z.array(z.string().min(1).max(120)).max(64).optional(),
    /** Required when the network has more than one approved hub. */
    hubDeviceId: z.string().uuid().optional(),
    ownerUserId: z.string().uuid().nullable().optional(),
  })
  .strict();

export const renameWireguardClientSchema = z
  .object({ name: z.string().min(1).max(63) })
  .strict();

export const wireguardClientTagsSchema = z
  .object({ tags: z.array(z.string().min(1).max(120)).max(64) })
  .strict();

export const wireguardPortalSchema = z
  .object({
    enabled: z.boolean(),
    /** UDP port; defaults to the current one or 11013. */
    port: z.number().int().min(1).max(65535).nullable().optional(),
    /**
     * Legacy (< 2.7.0) portal pool. Required to enable a legacy portal for the
     * first time; the panel suggests a free range beside the network CIDR.
     */
    clientCidr: z.string().min(1).max(64).nullable().optional(),
  })
  .strict();

export const wireguardPortalSchemaResponse = z.object({
  enabled: z.boolean(),
  port: z.number().int().nullable(),
  clientCount: z.number().int(),
  /** Which portal generation the hub supports (see the device schema). */
  mode: z.enum(["per-client", "legacy", "unknown"]),
  /** Legacy portal pool; null in per-client mode or when unset. */
  legacyClientCidr: z.string().nullable(),
});

export const wireguardPortalConfigSchema = z.object({
  /** Ready-to-use shared WireGuard config (contains a private key). */
  config: z.string(),
  filename: z.string(),
  mode: z.enum(["per-client", "legacy", "unknown"]),
  port: z.number().int().nullable(),
  clientCidr: z.string().nullable(),
  /** Names the legacy portal reports as connected. */
  connectedClients: z.array(z.string()),
  listener: z.string().nullable(),
});

export const wireguardConfigSchema = z.object({
  /** Ready-to-use WireGuard client config (contains a private key). */
  config: z.string(),
  filename: z.string(),
  client: wireguardClientSchema,
});

export const paramsWireguardClientSchema = z.object({
  clientId: z.string().uuid(),
});
