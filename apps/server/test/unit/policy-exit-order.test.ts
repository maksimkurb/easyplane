import { describe, expect, it } from "vitest";

import { acl } from "@easyplane/proto";
import {
  compilePolicy,
  evaluateChain,
  evaluateReachability,
  evaluateCidrReachability,
  normalizePolicyDocument,
  type CompileInput,
  type PolicyDevice,
} from "@easyplane/server";

/**
 * B-01 (anywhere includes shared LANs), B-02 (internet exits) and B-03 (rule
 * order). Every check follows a packet through the chains EasyTier runs
 * (easytier-core/src/peers/acl/filter.rs `classify_chain_type`): Outbound on
 * the sender, Inbound on a device destination, Forward on a router or an exit,
 * and Outbound again for the reply, which has no allow record to rely on.
 */
const device = (
  id: string,
  virtualIpv4: string,
  kind: "device" | "wireguard" = "device",
): PolicyDevice => ({ id, hostname: id, virtualIpv4, ownerUserId: null, tags: [], kind });

const devices = [
  device("laptop", "10.10.0.2"),
  device("guest", "10.10.0.3"),
  device("nas", "10.10.0.4"),
  // Shares a LAN and the internet.
  device("router", "10.10.0.6"),
  // Shares only the internet.
  device("exit", "10.10.0.7"),
  // Shares a LAN and uses `exit` for the internet.
  device("home", "10.10.0.8"),
  device("phone", "10.10.0.20", "wireguard"),
];

const ip = (id: string) => devices.find((entry) => entry.id === id)!.virtualIpv4;

const routes = [
  { deviceId: "router", kind: "subnet" as const, cidr: "192.168.50.0/24", state: "approved" as const },
  { deviceId: "router", kind: "exit_node" as const, cidr: "", state: "approved" as const },
  { deviceId: "exit", kind: "exit_node" as const, cidr: "", state: "approved" as const },
  { deviceId: "home", kind: "subnet" as const, cidr: "192.168.55.0/24", state: "approved" as const },
];

const ALL_TO_ALL = { name: "all", action: "allow", from: ["*"], to: ["*"] };
const BLOCK_ALL = { name: "block-all", action: "deny", from: ["*"], to: ["*"] };

function compile(
  rules: Array<Record<string, unknown>>,
  options: Partial<CompileInput> & { chains?: Record<string, unknown> } = {},
) {
  const { chains, ...input } = options;
  return compilePolicy(
    {
      document: normalizePolicyDocument({
        version: 2,
        hosts: { printer: "192.168.50.9" },
        subnets: { home: { cidr: "192.168.55.0/24", via: "home" } },
        rules,
        ...(chains ? { chains } : {}),
      }),
      devices,
      users: [],
      knownTags: [],
      routes,
      overlayCidr: "10.10.0.0/24",
      exitSelections: [
        { deviceId: "laptop", exitDeviceId: "router" },
        { deviceId: "home", exitDeviceId: "exit" },
      ],
      ...input,
    },
    (group) => group,
  );
}

type Compiled = ReturnType<typeof compile>;
const aclOf = (compiled: Compiled, id: string) => compiled.byDevice.get(id)!.acl;

/** Device to device, reply included. */
function reaches(compiled: Compiled, src: string, dst: string, port = 443) {
  return evaluateReachability({
    srcAcl: aclOf(compiled, src),
    dstAcl: aclOf(compiled, dst),
    srcIp: ip(src),
    dstIp: ip(dst),
    protocol: "tcp",
    port,
  }).allowed;
}

/** Device to an address behind a router or an internet exit, reply included. */
function reachesVia(
  compiled: Compiled,
  src: string,
  via: string,
  dstIp: string,
  port = 443,
  srcIp = ip(src),
) {
  return evaluateCidrReachability({
    srcAcl: aclOf(compiled, src),
    routerAcl: aclOf(compiled, via),
    routerIp: ip(via),
    srcIp,
    cidr: `${dstIp}/32`,
    protocol: "tcp",
    port,
  }).allowed;
}

describe("B-01: anywhere covers shared LANs", () => {
  it("lets everyone into an approved LAN with the default allow rule", () => {
    const compiled = compile([ALL_TO_ALL]);
    expect(reachesVia(compiled, "guest", "router", "192.168.50.10")).toBe(true);
    expect(reaches(compiled, "guest", "nas")).toBe(true);
  });

  it("does not cover a LAN that is not approved", () => {
    const compiled = compile([ALL_TO_ALL], {
      routes: routes.map((route) =>
        route.kind === "subnet" ? { ...route, state: "pending" as const } : route,
      ),
    });
    expect(reachesVia(compiled, "guest", "router", "192.168.50.10")).toBe(false);
  });

  it("keeps the port and source of the rule", () => {
    const compiled = compile([{ ...ALL_TO_ALL, from: ["device:laptop"], ports: ["443"] }]);
    expect(reachesVia(compiled, "laptop", "router", "192.168.50.10", 443)).toBe(true);
    expect(reachesVia(compiled, "laptop", "router", "192.168.50.10", 22)).toBe(false);
    expect(reachesVia(compiled, "guest", "router", "192.168.50.10", 443)).toBe(false);
  });

  it("applies to a deny as well", () => {
    const compiled = compile([
      { action: "deny", from: ["device:guest"], to: ["*"] },
      ALL_TO_ALL,
    ]);
    expect(reachesVia(compiled, "guest", "router", "192.168.50.10")).toBe(false);
    expect(reachesVia(compiled, "laptop", "router", "192.168.50.10")).toBe(true);
  });

  it("does not open one LAN to hosts of another through the reply rule", () => {
    const compiled = compile([
      { name: "lan-out", action: "allow", from: ["cidr:192.168.50.0/24"], to: ["*"] },
      { name: "home-out", action: "allow", from: ["subnet:home"], to: ["*"] },
    ], { subnets: [{ name: "home", cidr: "192.168.55.0/24", viaDeviceId: "home", approved: true }] });
    const decision = evaluateChain(aclOf(compiled, "home"), "Forward", {
      srcIp: "10.10.0.99",
      dstIp: "192.168.55.4",
      protocol: "tcp",
      dstPort: 22,
    });
    expect(decision.action).toBe("drop");
    const forward = aclOf(compiled, "home").aclV1!.chains.find(
      (chain) => chain.chainType === acl.ChainType.Forward,
    )!;
    const reply = forward.rules.find((rule) => rule.name === "home-out-reply-fwd")!;
    expect(reply.sourceIps).not.toContain("192.168.50.0/24");
  });
});

describe("B-02: internet exits in rules mode", () => {
  for (const [name, rules] of [
    ["the default allow rule", [ALL_TO_ALL]],
    ["no rules at all", []],
    ["a trailing deny-all", [BLOCK_ALL]],
  ] as const) {
    it(`serves exactly the selected devices with ${name}`, () => {
      const compiled = compile([...rules]);
      // Exit that also shares a LAN.
      expect(reachesVia(compiled, "laptop", "router", "8.8.8.8")).toBe(true);
      expect(reachesVia(compiled, "guest", "router", "8.8.8.8")).toBe(false);
      expect(reachesVia(compiled, "home", "router", "8.8.8.8")).toBe(false);
      // Exit without a LAN.
      expect(reachesVia(compiled, "home", "exit", "8.8.8.8")).toBe(true);
      expect(reachesVia(compiled, "guest", "exit", "8.8.8.8")).toBe(false);
      expect(reachesVia(compiled, "laptop", "exit", "8.8.8.8")).toBe(false);
    });
  }

  it("serves the approved LAN behind the selected device", () => {
    const compiled = compile([]);
    expect(reachesVia(compiled, "home", "exit", "8.8.8.8", 443, "192.168.55.4")).toBe(true);
    expect(reachesVia(compiled, "router", "exit", "8.8.8.8", 443, "192.168.50.4")).toBe(false);
  });

  it("does not open private networks behind the exit", () => {
    const compiled = compile([]);
    for (const address of [
      "192.168.50.10", // the exit's own shared LAN
      "192.168.1.1", // a LAN nobody shared
      "10.0.0.1",
      "172.16.0.1",
      "100.64.0.1",
      "169.254.169.254",
      "127.0.0.1",
    ]) {
      expect(reachesVia(compiled, "laptop", "router", address), address).toBe(false);
      expect(reachesVia(compiled, "home", "exit", address), address).toBe(false);
    }
  });

  it("does not open a shared subnet with public addresses", () => {
    const compiled = compile([], {
      routes: [...routes, { deviceId: "exit", kind: "subnet", cidr: "203.0.113.0/24", state: "approved" }],
    });
    expect(reachesVia(compiled, "home", "exit", "203.0.113.5")).toBe(false);
    expect(reachesVia(compiled, "home", "exit", "203.0.114.5")).toBe(true);
  });

  it("ignores a selection of a device that is not an approved exit", () => {
    const compiled = compile([], {
      exitSelections: [{ deviceId: "laptop", exitDeviceId: "nas" }, { deviceId: "guest", exitDeviceId: "home" }],
    });
    expect(reachesVia(compiled, "guest", "home", "8.8.8.8")).toBe(false);
    expect(aclOf(compiled, "nas").aclV1!.chains.map((chain) => chain.chainType)).not.toContain(
      acl.ChainType.Forward,
    );
  });

  it("closes an exit that the device declared and nobody approved yet", () => {
    const compiled = compile([ALL_TO_ALL], {
      routes: [{ deviceId: "exit", kind: "exit_node", cidr: "", state: "pending" }],
    });
    for (const user of ["home", "guest"]) {
      expect(reachesVia(compiled, user, "exit", "8.8.8.8")).toBe(false);
    }
  });

  it("applies explicit internet rules in order, never beyond the selected devices", () => {
    const compiled = compile([
      { action: "allow", from: ["*"], to: ["cidr:0.0.0.0/0"], protocol: "tcp", ports: ["443"] },
      { action: "deny", from: ["*"], to: ["cidr:0.0.0.0/0"] },
    ]);
    expect(reachesVia(compiled, "laptop", "router", "8.8.8.8", 443)).toBe(true);
    expect(reachesVia(compiled, "laptop", "router", "8.8.8.8", 25)).toBe(false);
    expect(reachesVia(compiled, "guest", "router", "8.8.8.8", 443)).toBe(false);
    expect(reachesVia(compiled, "laptop", "router", "192.168.1.1", 443)).toBe(false);
  });

  it("works with a default-block egress chain on both ends", () => {
    const block = { default: "block", enabled: true };
    const compiled = compile([], { chains: { inbound: block, outbound: block, forward: block } });
    expect(reachesVia(compiled, "laptop", "router", "8.8.8.8")).toBe(true);
    expect(reachesVia(compiled, "laptop", "router", "192.168.1.1")).toBe(false);
    expect(reachesVia(compiled, "guest", "router", "8.8.8.8")).toBe(false);
  });

  it("keeps broadcasts arriving at a device that only shares the internet", () => {
    const compiled = compile([]);
    for (const dstIp of ["10.10.0.255", "255.255.255.255", "224.0.0.251"]) {
      expect(
        evaluateChain(aclOf(compiled, "exit"), "Forward", {
          srcIp: ip("guest"),
          dstIp,
          protocol: "udp",
          dstPort: 5353,
        }).action,
        dstIp,
      ).toBe("allow");
    }
  });
});

describe("B-03: displayed order decides", () => {
  const exception = {
    name: "laptop-nas",
    action: "allow",
    from: ["device:laptop"],
    to: ["device:nas"],
    protocol: "tcp",
    ports: ["443"],
  };

  for (const [name, deny] of [
    ["deny all -> nas", { action: "deny", from: ["*"], to: ["device:nas"] }],
    ["deny laptop -> all", { action: "deny", from: ["device:laptop"], to: ["*"] }],
    ["deny all -> all", BLOCK_ALL],
  ] as const) {
    it(`an allow above "${name}" works, replies included`, () => {
      const compiled = compile([exception, deny]);
      expect(reaches(compiled, "laptop", "nas", 443)).toBe(true);
      expect(reaches(compiled, "laptop", "nas", 22)).toBe(false);
      expect(reaches(compiled, "nas", "laptop", 443)).toBe(false);
    });

    it(`an allow below "${name}" does not`, () => {
      const compiled = compile([deny, exception]);
      expect(reaches(compiled, "laptop", "nas", 443)).toBe(false);
    });
  }

  it("an any-port exception does not open the opposite direction", () => {
    const compiled = compile([
      { action: "allow", from: ["device:laptop"], to: ["device:nas"] },
      BLOCK_ALL,
    ]);
    expect(reaches(compiled, "laptop", "nas")).toBe(true);
    expect(reaches(compiled, "nas", "laptop")).toBe(false);
  });

  it("holds for a source that is part of the destination's own sources", () => {
    const compiled = compile([
      { action: "allow", from: ["*"], to: ["device:nas"], protocol: "tcp", ports: ["443"] },
      BLOCK_ALL,
    ]);
    expect(reaches(compiled, "laptop", "nas")).toBe(true);
  });

  it("holds for a shared LAN", () => {
    const allow = { action: "allow", from: ["device:laptop"], to: ["cidr:192.168.50.0/24"] };
    expect(
      reachesVia(compile([allow, BLOCK_ALL]), "laptop", "router", "192.168.50.10"),
    ).toBe(true);
    expect(
      reachesVia(compile([allow, BLOCK_ALL]), "guest", "router", "192.168.50.10"),
    ).toBe(false);
    expect(
      reachesVia(compile([BLOCK_ALL, allow]), "laptop", "router", "192.168.50.10"),
    ).toBe(false);
  });

  it("holds when the forward chain allows by default", () => {
    const chains = {
      inbound: { default: "block", enabled: true },
      outbound: { default: "allow", enabled: true },
      forward: { default: "allow", enabled: true },
    };
    const compiled = compile(
      [
        { action: "allow", from: ["device:laptop"], to: ["cidr:192.168.50.0/24"] },
        { action: "deny", from: ["*"], to: ["cidr:192.168.50.0/24"] },
      ],
      { chains },
    );
    expect(reachesVia(compiled, "laptop", "router", "192.168.50.10")).toBe(true);
    expect(reachesVia(compiled, "guest", "router", "192.168.50.10")).toBe(false);
  });

  it("enforces a deny for a wider range on the router too", () => {
    for (const cidr of ["cidr:192.168.0.0/16", "cidr:0.0.0.0/0"]) {
      const compiled = compile([
        { action: "deny", from: ["device:phone"], to: [cidr] },
        ALL_TO_ALL,
      ]);
      const forward = (src: string) =>
        evaluateChain(aclOf(compiled, "router"), "Forward", {
          srcIp: ip(src),
          dstIp: "192.168.50.10",
          protocol: "tcp",
          dstPort: 443,
        }).action;
      expect(forward("phone"), cidr).toBe("drop");
      expect(forward("guest"), cidr).toBe("allow");
    }
  });

  it("a single address behind a router can be an exception", () => {
    const compiled = compile([
      { action: "deny", from: ["device:guest"], to: ["host:printer"] },
      ALL_TO_ALL,
    ]);
    expect(reachesVia(compiled, "guest", "router", "192.168.50.9")).toBe(false);
    expect(reachesVia(compiled, "guest", "router", "192.168.50.10")).toBe(true);
    expect(
      evaluateChain(aclOf(compiled, "router"), "Forward", {
        srcIp: ip("guest"),
        dstIp: "192.168.50.9",
        protocol: "tcp",
        dstPort: 9100,
      }).action,
    ).toBe("drop");
  });

  it("raises replies to a WireGuard client only for a fixed service port", () => {
    // The phone runs no ACL of its own, so nothing would stop the NAS from
    // opening connections to it through an any-port reply rule.
    const from = ["device:phone"];
    const open = compile([{ action: "allow", from, to: ["device:nas"] }, BLOCK_ALL]);
    expect(reaches(open, "phone", "nas")).toBe(false);
    const bound = compile([{ ...exception, from }, BLOCK_ALL]);
    expect(reaches(bound, "phone", "nas")).toBe(true);
    expect(
      evaluateChain(aclOf(bound, "nas"), "Outbound", {
        srcIp: ip("nas"),
        dstIp: ip("phone"),
        protocol: "tcp",
        srcPort: 50_000,
        dstPort: 22,
      }).action,
    ).toBe("drop");
  });
});
