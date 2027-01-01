import { spawnSync } from "node:child_process"
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

import { afterEach, beforeEach, describe, expect, it } from "vitest"

/** Runs the real script as "root" on "Linux", with every outside command faked. */
describe("install.sh", () => {
  let bin = ""
  beforeEach(() => {
    bin = mkdtempSync(join(tmpdir(), "install-sh-"))
    stub("id", "echo 0")
    stub("uname", '[ "$1" = -m ] && echo x86_64 || echo Linux')
    stub("unzip", "exit 1")
    // The download is the first step that changes anything, so stop there.
    stub("curl", "exit 22")
  })
  afterEach(() => rmSync(bin, { recursive: true }))

  function stub(name: string, body: string) {
    writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`)
    chmodSync(join(bin, name), 0o755)
  }

  function run(unit: string, link = "wss://panel.example.org/token") {
    stub("systemctl", unit ? `echo "ExecStart=${unit} -c x"` : "exit 1")
    const script = resolve(import.meta.dirname, "../public/install.sh")
    return spawnSync("/bin/sh", [script, link], {
      encoding: "utf8",
      env: { PATH: `${bin}:/usr/bin:/bin` },
    })
  }

  it("refuses to replace an EasyTier service it did not create", () => {
    const result = run("/usr/bin/easytier-core")
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("already runs here")
    expect(result.stdout).not.toContain("Downloading")
  })

  it("installs on a clean system and updates its own service", () => {
    for (const unit of ["", "/opt/easyplane-easytier/easytier-core"])
      expect(run(unit).stderr).toContain("could not download EasyTier")
  })

  it("takes only a link and never runs what is inside it", () => {
    expect(run("", "panel.example.org/token").stderr).toContain("no link given")
    expect(run("", "ws://a/$(reboot)").stderr).toContain("unexpected characters")
  })
})
