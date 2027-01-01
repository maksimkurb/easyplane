/**
 * The manual step on Linux: EasyTier's `exit_nodes` only picks the exit for
 * packets that already entered the tunnel, so the device itself has to send its
 * internet there (docs/DEPLOY.md, "OpenWrt / Linux clients and exit nodes").
 *
 * Two half-internet routes win over the default route without replacing it.
 * Everything EasyTier itself talks to (the panel, meeting points, the other
 * devices) is pinned to the current path first, otherwise the tunnel would be
 * routed into itself. Routes on the tunnel interface vanish together with it,
 * which is also why a restart of EasyTier undoes the command.
 */

/** Only these characters reach a root shell; the values come from the API. */
const SAFE_HOST = /^(?=.*[a-zA-Z0-9])[a-zA-Z0-9.-]+$/
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/

export function isPublicIpv4(value: string): boolean {
  if (!IPV4.test(value)) return false
  const [a, b] = value.split(".").map(Number) as [number, number]
  return !(
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b < 128) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b < 32) ||
    (a === 192 && b === 168)
  )
}

/** Host of an endpoint URL (`tcp://host:port`), or null when it is unusable. */
export function endpointHost(url: string): string | null {
  const host = /^[a-z][a-z0-9+.-]*:\/\/([^/:?#[\]]+)/i.exec(url.trim())?.[1]
  if (!host || !SAFE_HOST.test(host) || host.startsWith("-")) return null
  if (/^(localhost|127\.|0\.0\.0\.0)/i.test(host)) return null
  return host
}

export function buildExitCommand(options: {
  /** The device's own address in the network; finds its tunnel interface. */
  address: string
  hosts: readonly string[]
}): string {
  const hosts = [...new Set(options.hosts)].filter((host) => SAFE_HOST.test(host))
  if (!IPV4.test(options.address) || hosts.length === 0) {
    throw new Error("an address and at least one host are required")
  }
  return `sudo sh -c '
set -eu
set -- $(ip -o -4 addr show | grep -F " ${options.address}/")
tun="\${2:-}"
[ -n "$tun" ] || { echo "EasyTier is not running. Internet works as usual."; exit 1; }
ip route del 0.0.0.0/1 dev "$tun" 2>/dev/null || true
ip route del 128.0.0.0/1 dev "$tun" 2>/dev/null || true
[ -z "$(ip route show 0.0.0.0/1)" ] || { echo "Another VPN is on. Internet works as usual."; exit 1; }
for host in ${hosts.join(" ")}; do
  addrs="$host"
  case "$host" in *[a-zA-Z]*) addrs="$(getent ahostsv4 "$host" | cut -d " " -f 1 | sort -u)";; esac
  [ -n "$addrs" ] || { echo "Cannot find $host. Internet works as usual."; exit 1; }
  for a in $addrs; do
    set -- $(ip -4 route get "$a")
    case "\${2:-}" in
      via) ip route replace "$a/32" via "$3" dev "$5";;
      dev) ip route replace "$a/32" dev "$3";;
    esac
  done
done
ip route add 0.0.0.0/1 dev "$tun"
ip route add 128.0.0.0/1 dev "$tun" || { ip route del 0.0.0.0/1 dev "$tun"; exit 1; }
echo Done
'`
}

export function buildExitUndoCommand(address: string): string {
  if (!IPV4.test(address)) throw new Error("an address is required")
  return `sudo sh -c '
set -- $(ip -o -4 addr show | grep -F " ${address}/")
ip route del 0.0.0.0/1 dev "$2"
ip route del 128.0.0.0/1 dev "$2"
echo Done
' 2>/dev/null`
}
