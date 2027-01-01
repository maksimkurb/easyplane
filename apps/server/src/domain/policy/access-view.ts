import { cidrsOverlap } from "../routes.js";
import {
  DEFAULT_ACCESS,
  accessDevices,
  accessTargets,
  deviceResourceKey,
  expandAccess,
  lanResourceKey,
  openTo,
  settingFor,
  type AccessTarget,
} from "./access.js";
import type { CompileInput } from "./compile.js";
import {
  subjectKind,
  type PolicyAccess,
  type PolicyAccessResource,
  type PolicyDocument,
  type PolicyMode,
  type PolicyRule,
} from "./document.js";
import { levelOf, reachFlows, type AccessLevel, type AccessSource, type AclSnapshot } from "./reach.js";
import { resolvePolicy, type ResolvedStatement } from "./resolve.js";

/** What the access page shows, derived from the same rules that are pushed. */

type ViewInput = Omit<CompileInput, "document">;

export interface AccessParty {
  key: string;
  kind: "device" | "lan";
  deviceId: string;
  name: string;
  cidr: string | null;
}

export interface AccessChange {
  source: AccessParty;
  target: AccessParty;
  before: AccessLevel;
  after: AccessLevel;
  /** Something that works now would stop working. */
  lost: boolean;
}

export interface AccessResourceView extends AccessParty {
  setting: PolicyAccessResource;
  /** False when the setting is the default of the list. */
  explicit: boolean;
  /** Explicit rules that change what the setting says. */
  rules: Array<{ index: number; name: string | null; action: "allow" | "deny" }>;
}

export interface AccessView {
  version: number;
  mode: PolicyMode;
  /** False while nothing is filtered, or the chain defaults let everybody in. */
  enforced: boolean;
  /** False until the list is saved for the first time. */
  configured: boolean;
  /** "Everyone may open everything" is the only rule; the list can replace it. */
  automaticRule: boolean;
  /** The list to edit: the stored one, or the one that fits this network. */
  access: PolicyAccess;
  /** Devices that are guests now, also through a group. */
  guestDeviceIds: string[];
  resources: AccessResourceView[];
  /** Keys each device can open; a missing key = it cannot. */
  reach: Array<{ deviceId: string; full: string[]; partly: string[] }>;
  /** The list as ordinary rules. */
  rules: PolicyRule[];
}

/** The rule older panels wrote when "by rules" was switched on. */
export function isAutomaticRule(rule: PolicyRule): boolean {
  const all = (subjects: readonly string[]) =>
    subjects.length === 1 && subjectKind(subjects[0]!) === "all";
  return (
    rule.enabled !== false &&
    rule.action === "allow" &&
    all(rule.from) &&
    all(rule.to) &&
    rule.protocol === "any" &&
    rule.ports.length === 0 &&
    rule.sourcePorts.length === 0 &&
    !rule.rateLimit
  );
}

function party(target: Omit<AccessParty, "name">, names: ReadonlyMap<string, string>): AccessParty {
  return {
    key: target.key,
    kind: target.kind,
    deviceId: target.deviceId,
    name: names.get(target.deviceId) ?? "",
    cidr: target.cidr,
  };
}

function namesOf(input: ViewInput): Map<string, string> {
  return new Map(input.devices.map((device) => [device.id, device.hostname]));
}

function ipLookup(input: ViewInput): (deviceId: string) => string {
  const ips = new Map(input.devices.map((device) => [device.id, device.virtualIpv4]));
  return (deviceId) => ips.get(deviceId) ?? "";
}

function deviceSources(input: ViewInput): AccessSource[] {
  return input.devices
    .filter((device) => device.virtualIpv4 !== "")
    .map((device) => ({
      key: deviceResourceKey(device.id),
      kind: "device",
      deviceId: device.id,
      ip: device.virtualIpv4,
      cidr: null,
    }));
}

/** Who gains and who loses access between two compiled states; losses first. */
export function accessChanges(
  input: ViewInput,
  before: AclSnapshot,
  after: AclSnapshot,
): AccessChange[] {
  const names = namesOf(input);
  const ipOf = ipLookup(input);
  const targets = accessTargets(input);
  // Hosts of a home LAN can open connections too, through their router.
  const lans = targets
    .filter((target) => target.kind === "lan")
    .map(
      (target): AccessSource => ({
        key: lanResourceKey(target.deviceId, target.cidr!),
        kind: "lan",
        deviceId: target.deviceId,
        ip: "",
        cidr: target.cidr,
      }),
    );
  const changes: AccessChange[] = [];
  for (const source of [...deviceSources(input), ...lans]) {
    for (const target of targets) {
      const flows = reachFlows([before, after], source, target, ipOf);
      if (!flows) continue;
      const [old, next] = flows as [boolean[], boolean[]];
      if (old.every((allowed, index) => allowed === next[index])) continue;
      changes.push({
        source: party(source, names),
        target: party(target, names),
        before: levelOf(old),
        after: levelOf(next),
        lost: old.some((allowed, index) => allowed && !next[index]),
      });
    }
  }
  const order = (change: AccessChange) => `${change.target.name}\n${change.source.name}`;
  return changes.sort(
    (left, right) =>
      Number(right.lost) - Number(left.lost) || order(left).localeCompare(order(right)),
  );
}

/** Explicit rules that open `target` to more, or close it to some, than `setting`. */
function rulesBeyond(
  statements: readonly ResolvedStatement[],
  target: AccessTarget,
  setting: PolicyAccessResource,
  allowed: ReadonlySet<string>,
  canOpen: (deviceId: string) => boolean,
): AccessResourceView["rules"] {
  const covers = (entry: ResolvedStatement["dst"][number]) =>
    entry.kind === "device"
      ? target.kind === "device" && entry.device.id === target.deviceId
      : target.cidr !== null &&
        (entry.kind !== "subnet" || !entry.viaDeviceId || entry.viaDeviceId === target.deviceId) &&
        !entry.cidr.includes(":") &&
        cidrsOverlap(entry.cidr, target.cidr);
  return statements
    .filter((entry) => {
      if (!entry.enabled || entry.fromAccess || !entry.dst.some(covers)) return false;
      const others = entry.srcDevices.filter((device) => device.id !== target.deviceId);
      if (entry.action === "deny") return others.some((device) => allowed.has(device.id));
      return (
        entry.srcCidrs.length > 0 ||
        entry.srcSubnets.length > 0 ||
        others.some(
          (device) => (setting.services || !allowed.has(device.id)) && canOpen(device.id),
        )
      );
    })
    .map((entry) => ({
      index: entry.index,
      name: entry.raw.name ?? null,
      action: entry.action,
    }));
}

export function buildAccessView(
  input: ViewInput,
  state: {
    version: number;
    mode: PolicyMode;
    document: PolicyDocument | null;
    /** What is pushed now; empty while the network is open. */
    acls: AclSnapshot;
  },
): AccessView {
  const { document, mode } = state;
  const rules = document?.rules ?? [];
  const automaticRule = rules.length === 1 && isAutomaticRule(rules[0]!);
  const filtered = mode !== "open" && document !== null;
  // A network with its own rules must not be opened by the first edit of the
  // list: there, whatever has no entry stays as the rules leave it.
  const access = document?.access ?? {
    ...DEFAULT_ACCESS,
    default: filtered && !automaticRule ? ("none" as const) : ("members" as const),
    // In an open network the hosts of a home LAN reach every device. Keep that
    // for whatever stays open; where rules already filter, they were closed.
    ...(filtered ? {} : { homes: true }),
  };
  const effective = { ...input, document: { ...(document ?? EMPTY_DOCUMENT), access } };
  const names = namesOf(input);
  const ipOf = ipLookup(input);
  const targets = accessTargets(input);

  const reach = deviceSources(input).map((source) => {
    const full: string[] = [];
    const partly: string[] = [];
    for (const target of targets) {
      const flows = reachFlows([state.acls], source, target, ipOf);
      const level = flows ? levelOf(flows[0]!) : "none";
      if (level === "full") full.push(target.key);
      if (level === "partly") partly.push(target.key);
    }
    return { deviceId: source.deviceId, full, partly };
  });
  const opens = new Map(
    reach.map((entry) => [entry.deviceId, new Set([...entry.full, ...entry.partly])]),
  );

  const statements = filtered
    ? resolvePolicy({ ...input, document }, { strict: false }).statements
    : [];
  const chains = document?.chains;
  const closed = (chain: "inbound" | "forward") =>
    chains?.[chain].enabled === true && chains[chain].default === "block";
  return {
    version: state.version,
    mode,
    enforced: filtered && closed("inbound") && closed("forward"),
    configured: document?.access !== undefined,
    automaticRule,
    access,
    guestDeviceIds: accessDevices(access.guests, effective).map((device) => device.id),
    resources: targets.map((target) => {
      const setting = settingFor(access, target.key);
      const allowed = new Set(openTo(setting.who, effective).map((device) => device.id));
      return {
        ...party(target, names),
        setting,
        explicit: target.key in access.resources,
        rules: rulesBeyond(statements, target, setting, allowed, (deviceId) =>
          Boolean(opens.get(deviceId)?.has(target.key)),
        ),
      };
    }),
    reach,
    rules: document?.access ? expandAccess(effective).rules.slice(rules.length) : [],
  };
}

const EMPTY_DOCUMENT: PolicyDocument = {
  version: 2,
  mode: "rules",
  subnets: {},
  tagOwners: {},
  hosts: {},
  chains: {
    inbound: { default: "block", enabled: true },
    outbound: { default: "allow", enabled: true },
    forward: { default: "block", enabled: true },
  },
  options: { strictTags: false, strictGroups: false },
  rules: [],
};
