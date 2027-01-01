import { describe, expect, it } from "vitest";

import {
  accessChanges,
  buildAccessView,
  compilePolicy,
  normalizePolicyDocument,
  type AclSnapshot,
  type CompileInput,
  type PolicyDevice,
} from "@easyplane/server";

/**
 * The access list. `opens` runs packets through the compiled ACLs, so these
 * checks cover the list, its rules and the compiler together.
 */
const device = (
  id: string,
  last: number,
  extra: Partial<PolicyDevice> = {},
): PolicyDevice => ({
  id,
  hostname: id,
  virtualIpv4: `10.10.0.${last}`,
  ownerUserId: null,
  tags: [],
  kind: "device",
  ...extra,
});

const base = {
  devices: [
    device("laptop", 2, { ownerUserId: "u-anna" }),
    device("phone", 3, { ownerUserId: "u-anna", kind: "wireguard" }),
    device("tv", 4, { tags: ["tag:toys"] }),
    device("nas", 5),
    device("router", 6),
  ],
  users: [{ id: "u-anna", email: "anna@home.example", groups: [] }],
  knownTags: ["tag:toys"],
  tagIds: new Map([["t-1", "tag:toys"]]),
  userGroups: [
    { id: "g-1", name: "family", source: "manual" as const, members: ["anna@home.example"] },
  ],
  routes: [
    { deviceId: "router", kind: "subnet" as const, cidr: "192.168.50.0/24", state: "approved" as const },
  ],
  overlayCidr: "10.10.0.0/24",
};
type Input = Omit<CompileInput, "document">;
const LAN = "lan:router:192.168.50.0/24";

const document = (raw: Record<string, unknown>) =>
  normalizePolicyDocument({ version: 2, mode: "rules", ...raw });

const compile = (raw: Record<string, unknown>, input: Input = base): AclSnapshot =>
  compilePolicy({ ...input, document: document(raw) }, (group) => group).byDevice;

function view(raw: Record<string, unknown> | null, input: Input = base, mode: "open" | "rules" = "rules") {
  return buildAccessView(input, {
    version: 1,
    mode,
    document: raw && document(raw),
    acls: raw && mode !== "open" ? compile(raw, input) : new Map(),
  });
}

function opens(raw: Record<string, unknown>, id: string, input: Input = base) {
  const entry = view(raw, input).reach.find((item) => item.deviceId === id)!;
  return { full: entry.full.sort(), partly: entry.partly.sort() };
}

const members = (extra: Record<string, unknown> = {}) => ({
  access: { guests: ["device:tv"], default: "members", resources: {}, ...extra },
});

describe("access list", () => {
  it("opens everything to members and nothing to guests, new home LANs included", () => {
    expect(opens(members(), "laptop").full).toEqual(["device:nas", "device:router", "device:tv", LAN]);
    expect(opens(members(), "phone").full).toEqual([
      "device:laptop",
      "device:nas",
      "device:router",
      "device:tv",
      LAN,
    ]);
    expect(opens(members(), "tv")).toEqual({ full: [], partly: [] });
  });

  it("restricts one resource without touching the others", () => {
    const raw = members({ resources: { "device:nas": { who: ["device:laptop"] } } });
    expect(opens(raw, "laptop").full).toContain("device:nas");
    expect(opens(raw, "router").full).toEqual(["device:laptop", "device:tv"]);
    expect(opens(raw, "phone").full).not.toContain("device:nas");
    // The NAS itself still reaches everybody.
    expect(opens(raw, "nas").full).toEqual(["device:laptop", "device:router", "device:tv", LAN]);
  });

  it("lets a guest open what names it, or what is open to everyone", () => {
    expect(opens(members({ resources: { [LAN]: { who: ["device:tv"] } } }), "tv").full).toEqual([LAN]);
    expect(opens(members({ resources: { [LAN]: { who: ["tag:t-1"] } } }), "tv").full).toEqual([LAN]);
    expect(opens(members({ resources: { "device:nas": { who: "everyone" } } }), "tv").full).toEqual([
      "device:nas",
    ]);
    expect(opens(members({ resources: { [LAN]: { who: ["device:tv"] } } }), "laptop").full).not.toContain(LAN);
  });

  it("adds one guest to all the members", () => {
    const raw = members({ resources: { [LAN]: { who: ["members", "device:tv"] } } });
    expect(opens(raw, "tv").full).toEqual([LAN]);
    expect(opens(raw, "laptop").full).toContain(LAN);
    const other = members({ guests: ["device:tv", "device:nas"], resources: { [LAN]: { who: ["members", "device:tv"] } } });
    expect(opens(other, "nas").full).toEqual([]);
  });

  it("makes guests of a whole group", () => {
    expect(opens({ access: { guests: ["tag:t-1"] } }, "tv").full).toEqual([]);
    expect(opens({ access: { guests: ["group:g-1"] } }, "laptop").full).toEqual([]);
    expect(opens({ access: { guests: ["group:g-1"] } }, "tv").full).toHaveLength(4);
  });

  it("matches people, groups and nobody", () => {
    for (const who of [["user:u-anna"], ["group:g-1"]]) {
      const raw = members({ resources: { "device:nas": { who } } });
      expect(opens(raw, "laptop").full).toContain("device:nas");
      expect(opens(raw, "phone").full).toContain("device:nas");
      expect(opens(raw, "router").full).not.toContain("device:nas");
    }
    for (const who of [[], ["tag:gone"], ["device:gone"], ["group:oidc:family"]]) {
      const raw = members({ resources: { "device:nas": { who } } });
      expect(opens(raw, "laptop").full).not.toContain("device:nas");
    }
  });

  it("survives renames, and a name that imitates an id gains nothing", () => {
    const raw = members({ resources: { "device:nas": { who: ["device:laptop"] } } });
    const renamed = base.devices.map((entry) =>
      entry.id === "laptop"
        ? { ...entry, hostname: "work" }
        : entry.id === "router"
          ? { ...entry, hostname: "laptop" }
          : entry,
    );
    expect(opens(raw, "laptop", { ...base, devices: renamed }).full).toContain("device:nas");
    expect(opens(raw, "router", { ...base, devices: renamed }).full).not.toContain("device:nas");
  });

  it("limits a resource to services and reports it as partly open", () => {
    const raw = members({
      resources: {
        "device:nas": { who: "members", services: [{ protocol: "tcp", ports: ["22", "445"] }] },
      },
    });
    expect(opens(raw, "laptop").partly).toEqual(["device:nas"]);
  });

  it("keeps a narrower LAN inside a wider one closed", () => {
    const input: Input = {
      ...base,
      routes: [
        { deviceId: "router", kind: "subnet", cidr: "192.168.0.0/16", state: "approved" },
        { deviceId: "router", kind: "subnet", cidr: "192.168.50.0/24", state: "approved" },
      ],
    };
    const raw = members({ resources: { [LAN]: { who: [] } } });
    expect(opens(raw, "laptop", input)).toEqual({
      full: ["device:nas", "device:router", "device:tv", "lan:router:192.168.0.0/16"],
      partly: [],
    });
  });

  it("works with every chain closed and with strict group proofs", () => {
    const chains = { inbound: "block", outbound: "block", forward: "block" };
    const raw = { ...members({ resources: { "device:nas": { who: ["device:laptop", "tag:t-1"] } } }), chains };
    expect(opens(raw, "laptop").full).toContain("device:nas");
    expect(opens(raw, "router").full).not.toContain("device:nas");
    const strict = { ...raw, options: { strictTags: true, strictGroups: true } };
    expect(opens(strict, "laptop").full).toContain("device:nas");
    expect(opens(strict, "tv").full).toContain("device:nas");
  });

  it("leaves explicit rules in charge", () => {
    const deny = { name: "no-ssh", action: "deny", from: ["*"], to: ["device:nas"], protocol: "tcp", ports: ["22"] };
    const allow = { action: "allow", from: ["device:tv"], to: ["device:nas"] };
    const raw = { rules: [deny, allow], ...members() };
    expect(opens(raw, "laptop").partly).toEqual(["device:nas"]);
    expect(opens(raw, "tv").partly).toEqual(["device:nas"]);
    const nas = view(raw).resources.find((entry) => entry.key === "device:nas")!;
    expect(nas.rules).toEqual([
      { index: 0, name: "no-ssh", action: "deny" },
      { index: 1, name: null, action: "allow" },
    ]);
    expect(view(raw).resources.find((entry) => entry.key === LAN)!.rules).toEqual([]);
  });

  it("changes nothing for a document without the list", () => {
    const rule = { action: "allow", from: ["device:laptop"], to: ["device:nas"] };
    expect(opens({ rules: [rule] }, "router").full).toEqual([]);
    const state = view({ rules: [rule] });
    // The first edit must not open the rest of a network that has own rules.
    expect(state).toMatchObject({ configured: false, automaticRule: false, rules: [] });
    expect(state.access.default).toBe("none");
  });

  it("recognises the automatic rule and an open network", () => {
    const automatic = { rules: [{ action: "allow", from: ["*"], to: ["*"] }] };
    expect(view(automatic)).toMatchObject({ automaticRule: true, enforced: true, access: { default: "members" } });
    expect(view(automatic, base, "open")).toMatchObject({ enforced: false, access: { default: "members" } });
    expect(view(null, base, "open").reach.find((entry) => entry.deviceId === "tv")!.full).toHaveLength(4);
    expect(view({ ...members(), chains: { inbound: "allow" } }).enforced).toBe(false);
  });

  it("rejects malformed references", () => {
    for (const access of [
      { guests: ["tv box"] },
      { guests: ["user:u-anna"] },
      { resources: { nas: { who: "members" } } },
      { resources: { "lan:router:192.168.50.7/24": { who: "members" } } },
      { resources: { "device:nas": { who: "members", services: [] } } },
      { resources: { "device:nas": { who: "members", services: [{ protocol: "tcp", ports: ["0"] }] } } },
    ]) {
      expect(() => document({ access })).toThrow();
    }
  });
});

describe("access changes", () => {
  const summary = (before: AclSnapshot, after: AclSnapshot) =>
    accessChanges(base, before, after).map(
      (change) => `${change.lost ? "-" : "+"}${change.source.key}>${change.target.key}:${change.after}`,
    );

  it("names who loses access, before who gains it", () => {
    const before = compile(members());
    const after = compile({
      access: {
        guests: [],
        resources: { "device:nas": { who: ["device:tv"], services: [{ protocol: "tcp", ports: ["445"] }] } },
      },
    });
    const changes = summary(before, after);
    expect(changes.filter((entry) => entry.startsWith("-"))).toEqual([
      "-device:laptop>device:nas:none",
      "-device:phone>device:nas:none",
      "-device:router>device:nas:none",
    ]);
    expect(changes.slice(3).every((entry) => entry.startsWith("+device:tv>"))).toBe(true);
    expect(changes).toContain("+device:tv>device:nas:partly");
  });

  it("reports a swapped port as a loss although both states are partly open", () => {
    const port = (value: string) =>
      compile({ rules: [{ action: "allow", from: ["device:tv"], to: ["device:nas"], protocol: "tcp", ports: [value] }] });
    expect(summary(port("80"), port("443"))).toEqual(["-device:tv>device:nas:partly"]);
  });

  it("shows that an open network's home LAN can no longer open devices", () => {
    const changes = summary(new Map(), compile({ access: { guests: [] } }));
    expect(changes).toEqual([
      `-${LAN}>device:laptop:none`,
      `-${LAN}>device:nas:none`,
      `-${LAN}>device:tv:none`,
    ]);
  });

  it("keeps the home LAN able to open what stays open, once the list says so", () => {
    const list = view(null, base, "open").access;
    expect(list.homes).toBe(true);
    expect(summary(new Map(), compile({ access: list }))).toEqual([]);

    // Restricting one device closes only that device, for the LAN as well.
    const nas = { ...list, resources: { "device:nas": { who: ["device:laptop"] } } };
    expect(summary(new Map(), compile({ access: nas }))).toEqual([
      "-device:phone>device:nas:none",
      "-device:router>device:nas:none",
      `-${LAN}>device:nas:none`,
      "-device:tv>device:nas:none",
    ]);

    // Nothing that was closed opens: not the LAN itself, not with a guest
    // router, and not in a network whose rules already filter.
    const closed = compile({ access: { ...list, resources: { [LAN]: { who: ["device:tv"] } } } });
    const old = compile({ access: { guests: [], resources: { [LAN]: { who: ["device:tv"] } } } });
    expect(
      summary(old, closed).filter((entry) => entry.includes(`>${LAN}`)),
    ).toEqual([]);
    const guest = compile({ access: { ...list, guests: ["device:router"] } });
    const guestOld = compile({ access: { guests: ["device:router"] } });
    expect(summary(guestOld, guest)).toEqual([]);
    const automatic = { rules: [{ action: "allow", from: ["*"], to: ["*"] }] };
    expect(view(automatic).access.homes).toBeUndefined();
  });

  it("finds nothing when the automatic rule is replaced by the list", () => {
    const automatic = compile({ rules: [{ action: "allow", from: ["*"], to: ["*"] }] });
    expect(summary(automatic, compile({ access: {} }))).toEqual([]);
  });

  it("sees a rule that covers only one host of a LAN", () => {
    const one = (host: string) =>
      compile({ rules: [{ action: "allow", from: ["device:tv"], to: [`cidr:${host}`] }] });
    expect(summary(one("192.168.50.9"), one("192.168.50.10"))).toEqual([`-device:tv>${LAN}:partly`]);
  });
});
