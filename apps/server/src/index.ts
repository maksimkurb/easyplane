export {
  ControlPlaneServer,
  type ControlPlaneOptions,
  type ControlPlaneAddresses,
} from "./control/control-plane.js";
export { ManagedClient, type HeartbeatSnapshot } from "./control/managed-client.js";
export { RemoteWebClient } from "./control/remote-client.js";
export { buildMinimalNetworkConfig, type MinimalNetworkConfigOptions } from "./config/network-config.js";
export { createLogger, createSilentLogger, type Logger } from "./logger.js";
export { RpcSession } from "./rpc/session.js";
export {
  RpcRemoteError,
  decompressBody,
  decompressZstd,
  decompressZstdFallback,
  makeRemoteError,
  remoteErrorToMessage,
} from "./rpc/codec.js";
export {
  WEB_CLIENT_SERVICE,
  WEB_SERVER_SERVICE,
  WebClientMethod,
  WebServerMethod,
} from "./rpc/descriptors.js";
export { buildTunnelPayload, decodePeerManagerHeader, type PeerManagerHeader } from "./protocol/peer-header.js";
export {
  NOISE_MAGIC,
  NOISE_PROLOGUE,
  PEER_MANAGER_HEADER_SIZE,
  PacketType,
} from "./protocol/constants.js";
export {
  deriveTrafficKey,
  openAeadPayload,
  sealAeadPayload,
  SecureDatagramSession,
  SecureDirection,
} from "./protocol/secure-datagram.js";
export { noiseInitiate, noiseRespond } from "./protocol/noise.js";
export { acceptLink, type AcceptedLink, type TunnelLink } from "./transport/link.js";
export { TcpConfigServerListener } from "./listener/tcp-listener.js";
export { WsConfigServerListener } from "./listener/ws-listener.js";
export {
  UdpConfigServerListener,
  UDP_TUNNEL_HEADER_SIZE,
  UdpPacketType,
} from "./listener/udp-listener.js";
export {
  FrameQueue,
  tcpFrameTransport,
  websocketFrameTransport,
  type FrameTransport,
  type TransportKind,
} from "./transport/frames.js";

// M1
export { readEnv, type AppEnv, type OidcProviderConfig } from "./env.js";
export { createDatabase, type Database, type DatabaseHandle } from "./db/client.js";
export { runMigrations } from "./db/migrate.js";
export * as schema from "./db/schema.js";
export { compareDevicesForList } from "./db/repositories.js";
export { createAppContext, VERSION, type AppContext } from "./app/context.js";
export { buildApp, type BuildAppOptions } from "./app/build-app.js";
export {
  mapIdentity,
  getGroups,
  type MappedIdentity,
} from "./auth/claims.js";
export { OidcClient, createPkcePair, codeChallenge } from "./auth/oidc.js";
export { SessionService, SESSION_COOKIE, CSRF_COOKIE } from "./auth/session.js";
export {
  AuthService,
  AuthError,
  sanitizeReturnTo,
  type CompletedLogin,
} from "./auth/service.js";
export {
  evaluateInvite,
  type InviteEvaluation,
  type InviteRejection,
} from "./domain/invite.js";
export {
  computeDeviceStatus,
  type DeviceStatus,
  type ApprovalState,
  type OnlineState,
  type SyncState,
} from "./domain/device-status.js";
export {
  DEVICE_DESCRIPTION_MAX_LENGTH,
  isDeviceDescriptionLengthValid,
  normalizeDeviceDescription,
} from "./domain/device-description.js";
export {
  desiredConfigSchema,
  normalizeDesiredConfig,
  buildNetworkConfig,
  configMatchesDesired,
  configPermissionOf,
  describeConfigMismatch,
  isConfigReadOnly,
  CONFIG_PERMISSION_NO_DELETE,
  CONFIG_PERMISSION_READ_ONLY,
  type DesiredConfig,
} from "./domain/desired-config.js";
export {
  EXIT_NODES_FIELD,
  eligibleExitNodeTargets,
  exitNodeIpv4For,
  isApprovedExitNode,
  isEligibleExitNodeTarget,
  normalizeExitNodeIps,
  resolveExitNodeIps,
  sameExitNodeList,
  type ExitNodeRouteRecord,
  type ExitNodeSourceDevice,
  type ExitNodeTargetDevice,
} from "./domain/exit-nodes.js";
export {
  buildRevisionSnapshot,
  snapshotJson,
  withSnapshotDefaults,
  type RevisionSnapshot,
  type RevisionSnapshotInput,
} from "./domain/revision-snapshot.js";
export {
  applySettings,
  EASYTIER_DEFAULT_SETTINGS,
  effectiveDesiredConfig,
  effectiveP2pOnly,
  explicitNetworkSettings,
  networkBaseConfig,
  networkDefaults,
  networkOverridesSchema,
  networkSettingsSchema,
  NETWORK_DEFAULT_FIELDS,
  overridesFor,
  readNetworkOverrides,
  resolveNetworkSettings,
  sanitizeNetworkDefaults,
  settingsFromConfig,
  type NetworkOverrides,
  type NetworkSettings,
} from "./domain/network-settings.js";
export {
  buildManagedCredentials,
  buildMemberSecureMode,
  credentialExpiry,
  credentialGroupsFromTags,
  credentialStatusAt,
  DEFAULT_CREDENTIAL_TTL_DAYS,
  CREDENTIAL_RENEW_RATIO,
  effectiveRole,
  isCredentialUsable,
  knowsNetworkSecret,
  managedCredentialsMatch,
  type CredentialMaterial,
} from "./domain/credentials.js";
export {
  credentialPublicKey,
  generateCredentialKeypair,
  isCredentialKey,
  type CredentialKeypair,
} from "./security/credential-keys.js";
export {
  DEFAULT_LEGACY_CLIENT_CIDR,
  DEFAULT_WIREGUARD_PORT,
  MAX_WIREGUARD_CLIENTS_PER_HUB,
  PER_CLIENT_PORTAL_MIN_VERSION,
  buildVpnPortalConfig,
  cidrOverlapsAny,
  compareEasyTierVersions,
  describeVpnPortalMismatch,
  findClientConfig,
  formatPortalVirtualIp,
  interpretPortalProbe,
  isPortalApplyError,
  isValidWireguardPort,
  legacyClientConfig,
  legacyConnectedClients,
  legacyPortalConfigHint,
  legacyPortalReplyError,
  legacyPortalUrl,
  mapPortalState,
  parseEasyTierVersion,
  portalListener,
  portalModeForDevice,
  portalModeForVersion,
  portalStatuses,
  portalVirtualIpProblem,
  readPortalApplyError,
  readPortalSnapshot,
  resolveClientEndpoint,
  pickClientHost,
  resolvePortalMode,
  vpnPortalConfigMatches,
  withPortalApplyError,
  withPortalSnapshot,
  withoutPortalApplyError,
  wireguardListenAddress,
  type EasyTierVersion,
  type PortalApplyError,
  type PortalProbeSnapshot,
  type WireguardClientState,
  type WireguardPortalClient,
  type WireguardPortalMode,
  type WireguardPortalSettings,
  type WireguardPortalState,
  type WireguardPortalStatus,
} from "./domain/wireguard.js";
export {
  DRIFT_BACKOFF_CAP_MS,
  DRIFT_BACKOFF_START_MS,
  desiredFingerprint,
  driftBackoffMs,
  nextDriftState,
  readDriftState,
  shouldBackOff,
  withoutDriftState,
  type DriftState,
} from "./domain/drift.js";
export {
  CredentialService,
  fingerprint,
  publicKeyOf,
  type CredentialDto,
  type CredentialMigrationPlan,
  type CredentialServiceOptions,
} from "./services/credential-service.js";
export {
  activePolicyVersion,
  nextRevisionNumber,
  latestRevision,
  planRollback,
  type RevisionRecord,
  type RollbackPlan,
} from "./domain/revisions.js";
export {
  DEFAULT_HUB_LISTEN_PORT,
  HUB_PUBLIC_IP_ADD_STABLE_MS,
  HUB_PUBLIC_IP_OBSERVATION_KEY,
  HUB_PUBLIC_IP_REMOVE_STABLE_MS,
  HUB_PUBLIC_IP_RETAINED_REMOVE_STABLE_MS,
  autoHubEndpoints,
  effectiveHubEndpoints,
  effectiveHubExternalPort,
  effectiveHubListenPort,
  effectiveListenerUrls,
  hubPublicIpsChanged,
  isValidHubPort,
  normalizePublicIpv4List,
  observeHubPublicIps,
  readHubPublicIpObservationState,
  type HubEndpointDevice,
  type HubListenerDevice,
  type HubPublicIpObservationOptions,
  type HubPublicIpObservationResult,
  type HubPublicIpObservationState,
} from "./domain/hub.js";
export {
  ALL_FEATURES_SUPPORTED,
  CLIENT_FEATURES,
  deviceFeatures,
  featureStatus,
  featureSupportFor,
  networkFeatures,
  versionAtLeast,
  type ClientFeature,
  type FeatureStatus,
} from "./domain/client-features.js";
export {
  derpBlockers,
  derpHoldReason,
  derpIdentityProblem,
  normalizeDerpUrls,
  usesSecureMode,
  validateDerpUrl,
} from "./domain/derp.js";
export {
  PEER_URL_MAX_LENGTH,
  PEER_URL_SCHEMES,
  compilePeerList,
  compilePeerUrls,
  dedupePeerUrls,
  isValidPeerUrl,
  peerUrlKey,
  peerUrlSchema,
  validatePeerUrl,
  type CompilePeerUrlsInput,
  type CompiledPeer,
  type PeerCompilerDevice,
  type PeerCompilerEntry,
  type PeerSource,
  type PeerUrlScheme,
} from "./domain/peers.js";
export { allocateIpv4, parseCidr, parseIpv4, formatIpv4 } from "./domain/ip.js";
export {
  SecretBox,
  constantTimeEqual,
  deterministicUuid,
  generateNetworkSecret,
  parseEncryptionKey,
  randomToken,
  sha256Hex,
  slugify,
} from "./security/crypto.js";
export { AuditService, sanitizeAuditMetadata } from "./services/audit.js";
export {
  UnknownTokenRateLimiter,
  DeviceService,
  type DeviceDto,
  type HubUpdateSettings,
  type RevisionDto,
} from "./services/device-service.js";
export { DeviceSessionRegistry } from "./services/device-sessions.js";
export {
  DeviationService,
  type ConfigBaseline,
  type DeviationDto,
} from "./services/deviation-service.js";
export {
  RevisionService,
  exitDeviceIdFromConfig,
  type RecordedRevision,
  type RevisionActor,
  type RevisionSource,
} from "./services/revision-service.js";
export { InviteService, type InviteDto } from "./services/invite-service.js";
export { NetworkService, type NetworkDto, type NetworkPeerDto } from "./services/network-service.js";
export {
  instanceIdFor,
  PushService,
  pushNetworkDevices,
  type PushResult,
} from "./services/push-service.js";

// M2
export * from "./domain/policy/index.js";
export { canonicalAcl } from "./domain/policy/canonical.js";
export {
  DEFAULT_MAGIC_DNS_ZONE,
  allocateDnsLabel,
  compileDnsRecords,
  isValidDnsLabel,
  magicDnsName,
  normalizeDnsZone,
  toDnsLabel,
  type ResolvedName,
} from "./domain/magic-dns.js";
export {
  acceptedRoutesFor,
  approvedExitNode,
  approvedNetworkSubnetCidrs,
  approvedSubnetCidrs,
  buildRouteReport,
  cidrContains,
  declarableCidr,
  declaredExitNode,
  declaredSubnetCidrs,
  isDeclaredRouteAdvertised,
  mergePeerObservations,
  ownLanCidrs,
  cidrsOverlap,
  ipv4ToHostCidr,
  normalizeCidr,
  validateSubnetRequest,
  DECLARED_ADVERTISED_WINDOW_MS,
  type PeerObservation,
  type PeerObservationRecord,
  type ReportedInstance,
  type RouteKind,
  type RouteRecord,
  type RouteReport,
  type RouteSource,
  type RouteState,
} from "./domain/routes.js";
export {
  PolicyService,
  type CompiledAclSummary,
  type PolicyVersionDto,
  type PreviewResult,
} from "./services/policy-service.js";
export {
  RouteService,
  type DeviceRouteDto,
  type RouteReportDto,
} from "./services/route-service.js";
export {
  WireguardService,
  type CreateWireguardClientInput,
  type WireguardClientDto,
  type WireguardPortalSettingsDto,
} from "./services/wireguard-service.js";
export { AppError } from "./services/errors.js";

// M4: import flows, hardening and observability
export * from "./import/index.js";
export { AcceptRateLimiter, findSilentClients, type LivenessClient } from "./control/limits.js";
export { MetricsRegistry, METRIC_NAMES } from "./observability/metrics.js";
export { collectMetrics } from "./observability/scrape.js";
export { startInternalMetricsServer } from "./observability/metrics-server.js";

// M3: realtime browser updates and topology
export {
  RealtimeHub,
  RealtimeLimitError,
  type RealtimeHubOptions,
  type RealtimeIdentity,
  type RealtimeSubscription,
  type RealtimeSubscriptionOptions,
  type RealtimeSubscriber,
} from "./realtime/hub.js";
export {
  defaultTopics,
  type RealtimeEvent,
  type RealtimeEventData,
  type RealtimeEventInput,
  type RealtimeEventType,
  type RealtimeTopic,
} from "./realtime/events.js";
export { SSE_HEARTBEAT_SECONDS, serializeSseEvent } from "./realtime/sse.js";
export {
  compareTopologyLinks,
  compareTopologyNodes,
  deriveTopology,
  formatIpv4Inet,
  natTypeName,
  normalizeTunnelProtocol,
  type LinkDirection,
  type LinkKind,
  type NetworkTopologySnapshot,
  type RawPeerConnection,
  type RawPeerRoute,
  type TopologyLink,
  type TopologyLinkEvidence,
  type TopologyNode,
  type TopologyObservation,
  type TopologyObserverInput,
  type TopologyStats,
  type TunnelProtocol,
} from "./topology/derive.js";
export {
  TopologyService,
  type CollectResult,
  type TopologyServiceOptions,
} from "./topology/collector.js";
export {
  TOPOLOGY_DEFAULT_INTERVALS,
  mapWithConcurrency,
  nextTopologyDelay,
  normalizeTopologyIntervals,
  type TopologyIntervalOptions,
} from "./topology/scheduler.js";
