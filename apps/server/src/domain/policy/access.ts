import { cidrContains, normalizeCidr, subtractCidrs } from "../routes.js";
import type { PolicyAccess, PolicyAccessResource, PolicyDocument, PolicyRule } from "./document.js";
import {
  matchUser,
  tagGroupName,
  userGroupName,
  type PolicyDevice,
  type ResolveInput,
} from "./resolve.js";

/**
 * The access list ("who may open what") -> ordinary allow rules.
 *
 * `resolvePolicy` calls `expandAccess` before anything else, so the compiler,
 * the previews and the access page all see the same rules. There are no deny
 * rules here: what nobody is allowed to open falls to the chain defaults.
 *
 * Everything is referenced by id. A device, tag or group that is renamed keeps
 * its access; one that is deleted matches nobody, and ids are never reused.
 */

export const DEFAULT_ACCESS: PolicyAccess = { guests: [], default: "members", resources: {} };

export function deviceResourceKey(deviceId: string): string {
  return `device:${deviceId}`;
}

/** The router and the range, so sharing the same LAN again keeps its setting. */
export function lanResourceKey(deviceId: string, cidr: string): string {
  return `lan:${deviceId}:${normalizeCidr(cidr)}`;
}

/** `lan:<router id>:<cidr>`, used by access resources and as a rule subject. */
export function parseLan(value: string): { deviceId: string; cidr: string } | null {
  const match = /^lan:([A-Za-z0-9-]{1,64}):([\d.]+\/\d{1,2})$/.exec(value);
  if (!match) return null;
  try {
    return { deviceId: match[1]!, cidr: normalizeCidr(match[2]!) };
  } catch {
    return null;
  }
}

type AccessInput = Pick<
  ResolveInput,
  "document" | "devices" | "users" | "routes" | "userGroups" | "tagIds"
>;

/** A tag or people group by id, or null when it is gone. */
function findGroup(
  ref: string,
  input: AccessInput,
): { subject: string; has: (device: PolicyDevice) => boolean } | null {
  if (ref.startsWith("tag:")) {
    const stored = input.tagIds?.get(ref.slice("tag:".length));
    if (!stored) return null;
    const subject = tagGroupName(stored);
    return { subject, has: (device) => device.tags.some((tag) => tagGroupName(tag) === subject) };
  }
  const id = ref.slice("group:".length);
  const group = (input.userGroups ?? []).find((entry) =>
    id.startsWith("oidc:")
      ? entry.source === "oidc" && entry.name === id.slice("oidc:".length)
      : entry.id === id,
  );
  if (!group) return null;
  return {
    subject: userGroupName(group.name),
    has: (device) => {
      const owner = input.users.find((user) => user.id === device.ownerUserId);
      return owner !== undefined && matchUser(group, owner);
    },
  };
}

/** The devices a list of references names right now. */
export function accessDevices(refs: readonly string[], input: AccessInput): PolicyDevice[] {
  const tests = refs.map((ref): ((device: PolicyDevice) => boolean) => {
    if (ref === "members") {
      const members = new Set(memberDevices(input).map((device) => device.id));
      return (device) => members.has(device.id);
    }
    const id = ref.slice(ref.indexOf(":") + 1);
    if (ref.startsWith("device:")) return (device) => device.id === id;
    if (ref.startsWith("user:")) return (device) => device.ownerUserId === id;
    return findGroup(ref, input)?.has ?? (() => false);
  });
  return input.devices.filter(
    (device) => device.virtualIpv4 !== "" && tests.some((test) => test(device)),
  );
}

/** `autogroup:members`: every approved device that is not a guest. */
export function memberDevices(input: AccessInput): PolicyDevice[] {
  const guests = new Set(
    accessDevices(input.document.access?.guests ?? [], input).map((device) => device.id),
  );
  return input.devices.filter((device) => device.virtualIpv4 !== "" && !guests.has(device.id));
}

/** The devices a setting opens its resource to. */
export function openTo(who: PolicyAccessResource["who"], input: AccessInput): PolicyDevice[] {
  if (who === "members") return memberDevices(input);
  if (who === "everyone") return input.devices.filter((device) => device.virtualIpv4 !== "");
  return accessDevices(who, input);
}

export interface AccessTarget {
  key: string;
  kind: "device" | "lan";
  deviceId: string;
  /** Set for a LAN. */
  cidr: string | null;
  /** What the resource covers; a LAN leaves out narrower LANs inside it. */
  ranges: string[];
}

/**
 * Everything the list can open: approved devices and approved home LANs. A
 * WireGuard client is left out, because no filter runs on it that could keep
 * anybody away.
 */
export function accessTargets(input: Pick<AccessInput, "devices" | "routes">): AccessTarget[] {
  const approved = input.devices.filter(
    (device) => device.virtualIpv4 !== "" && device.kind !== "wireguard",
  );
  const ids = new Set(approved.map((device) => device.id));
  const lans = input.routes.filter(
    (route) => route.kind === "subnet" && route.state === "approved" && ids.has(route.deviceId),
  );
  return [
    ...approved.map((device) => ({
      key: deviceResourceKey(device.id),
      kind: "device" as const,
      deviceId: device.id,
      cidr: null,
      ranges: [`${device.virtualIpv4}/32`],
    })),
    ...lans.map((lan) => {
      const cidr = normalizeCidr(lan.cidr);
      const inside = lans
        .map((other) => normalizeCidr(other.cidr))
        .filter((other) => other !== cidr && cidrContains(cidr, other));
      return {
        key: lanResourceKey(lan.deviceId, cidr),
        kind: "lan" as const,
        deviceId: lan.deviceId,
        cidr,
        ranges: subtractCidrs(cidr, inside),
      };
    }),
  ];
}

/** The setting of one resource: its own, or the list's default. */
export function settingFor(access: PolicyAccess, key: string): PolicyAccessResource {
  return access.resources[key] ?? { who: access.default === "members" ? "members" : [] };
}

/** Appends the access list to the document's rules, after every explicit one. */
export function expandAccess(input: AccessInput): PolicyDocument {
  const { document } = input;
  const access = document.access;
  if (!access) return document;
  // A group proof applies to a whole rule, so with strict matching a group
  // must not share its rule with devices that cannot present it.
  const strict = document.options.strictTags || document.options.strictGroups;

  const settings = new Map<string, { setting: PolicyAccessResource; targets: AccessTarget[] }>();
  for (const target of accessTargets(input)) {
    const setting = settingFor(access, target.key);
    const id = JSON.stringify([setting.who, setting.services ?? null]);
    const entry = settings.get(id) ?? { setting, targets: [] };
    entry.targets.push(target);
    settings.set(id, entry);
  }

  const lans = accessTargets(input).filter((target) => target.kind === "lan");
  const members = new Set(memberDevices(input).map((device) => device.id));
  /** LAN hosts go with their router: "all but guests" leaves a guest's LAN out. */
  const homesFor = (who: PolicyAccessResource["who"]): string[] =>
    access.homes && (who === "everyone" || who.includes("members"))
      ? lans.filter((lan) => who === "everyone" || members.has(lan.deviceId)).map((lan) => lan.key)
      : [];

  const hostnames = new Map(input.devices.map((device) => [device.id, device.hostname]));
  const rules: PolicyRule[] = [];
  for (const { setting, targets } of settings.values()) {
    const sources = sourceSubjects(setting.who, input, strict);
    const homes = homesFor(setting.who);
    if (homes.length > 0) sources.push(homes);
    const to = targets.flatMap((target) =>
      target.kind === "device"
        ? [target.key]
        : target.ranges.map((range) => `lan:${target.deviceId}:${range}`),
    );
    if (to.length === 0) continue;
    const label =
      targets.length === 1
        ? `${targets[0]!.kind === "lan" ? "lan-" : ""}${hostnames.get(targets[0]!.deviceId) ?? "device"}`
        : setting.who === "members" && !setting.services
          ? "members"
          : `group-${rules.length + 1}`;
    for (const from of sources) {
      for (const service of setting.services ?? [{ protocol: "any" as const, ports: [] }]) {
        rules.push({
          name: `access-${label}`,
          enabled: true,
          action: "allow",
          from,
          to,
          protocol: service.protocol,
          ports: service.ports,
          sourcePorts: [],
          stateful: true,
        });
      }
    }
  }
  return { ...document, rules: [...document.rules, ...rules] };
}

function sourceSubjects(
  who: PolicyAccessResource["who"],
  input: AccessInput,
  strict: boolean,
): string[][] {
  if (who === "members") return [["autogroup:members"]];
  if (who === "everyone") return [["*"]];
  const devices = accessDevices(
    who.filter((ref) => ref.startsWith("device:") || ref.startsWith("user:")),
    input,
  ).map((device) => deviceResourceKey(device.id));
  const groups = who
    .filter((ref) => ref.startsWith("tag:") || ref.startsWith("group:"))
    .flatMap((ref) => findGroup(ref, input)?.subject ?? []);
  // Last, or the rule reads as "everyone except guests and <that guest>".
  const members = who.includes("members") ? ["autogroup:members"] : [];
  const sets = strict
    ? [[...devices, ...members], ...groups.map((group) => [group])]
    : [[...devices, ...groups, ...members]];
  return sets.filter((set) => set.length > 0);
}
