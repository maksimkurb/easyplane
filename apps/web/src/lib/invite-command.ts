/**
 * Invite URLs are the EasyTier config-server URL with the invite token as the
 * last path segment (verified against easytier-core 2.6.4: the client
 * percent-decodes it and also sends it as HeartbeatRequest.user_token).
 */
export function normalizeConfigServerBase(base: string): string {
  let value = base.trim().replace(/\/+$/, "")
  if (value === "") value = "wss://localhost"
  if (value.startsWith("https://")) value = `wss://${value.slice("https://".length)}`
  else if (value.startsWith("http://")) value = `ws://${value.slice("http://".length)}`
  else if (!/^(ws|wss|tcp|udp):\/\//.test(value)) value = `wss://${value}`
  return value
}

export function buildInviteUrl(base: string, token: string): string {
  return `${normalizeConfigServerBase(base)}/${encodeURIComponent(token)}`
}

/**
 * Commands that connect a device to this network and to nothing else.
 *
 * `script` is the panel's own installer (public/install.sh). EasyTier's
 * install.sh must not be offered: it also starts a service that joins the
 * public network "default". Its PowerShell script only copies the files and
 * starts nothing, so Windows uses it (the script is pinned to a release).
 */
export function connectCommands(panelOrigin: string, url: string) {
  return {
    script: `curl -fsSL ${panelOrigin}/install.sh | sudo sh -s -- '${url}'`,
    windowsInstall: `irm https://raw.githubusercontent.com/EasyTier/EasyTier/v2.7.2/script/install.ps1 | iex`,
    windowsConnect: `& "$env:ProgramFiles\\EasyTier\\easytier-cli.exe" service install --core-args --config-server '${url}'; & "$env:ProgramFiles\\EasyTier\\easytier-cli.exe" service start`,
    core: `easytier-core --config-server '${url}'`,
    docker: `docker run -d --name easytier --restart unless-stopped --network host --cap-add NET_ADMIN --device /dev/net/tun easytier/easytier:latest --config-server '${url}'`,
  }
}
