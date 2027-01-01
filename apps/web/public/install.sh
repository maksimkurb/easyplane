#!/bin/sh
# Installs EasyTier and connects this computer to ONE network: the one behind
# the EasyPlane link given as the argument.
#
#   curl -fsSL https://panel.example.org/install.sh | sudo sh -s -- 'wss://panel.example.org/<token>'
#
# EasyTier's own install.sh is not used on purpose: it also starts a service
# that joins the public network "default" (password "default").
#
# Linux with systemd or OpenRC, and macOS. Run it again to update EasyTier.
set -eu

VERSION=v2.7.2
DIR=/opt/easyplane-easytier

fail() { printf 'Error: %s\n' "$1" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || fail "\"$1\" is not installed. Install it and run the command again."; }

main() {
  link=${1:-}
  case $link in
    *[!A-Za-z0-9:/?\&=._~@+\[\]-]*) fail "the link contains unexpected characters. Copy the whole command from the panel." ;;
    ws://?*/?* | wss://?*/?* | tcp://?*/?* | udp://?*/?*) ;;
    *) fail "no link given. Copy the whole command from the panel." ;;
  esac
  [ "$(id -u)" = 0 ] || fail "run it as root: put sudo before sh."
  need curl
  need unzip

  os=$(uname -s)
  case "$os $(uname -m)" in
    "Linux x86_64" | "Linux amd64")
      asset=linux-x86_64 sha=5778924eea15fc83f5019cbc26f578bb7d20e9e597c9306244d3561304b1329f ;;
    "Linux aarch64" | "Linux arm64")
      asset=linux-aarch64 sha=61e122eb92a778f8128629ebf4e606ba9f16adf1ca734e0b8a120cef0cd22234 ;;
    "Linux armv7"*)
      asset=linux-armv7hf sha=143fe8448d107ae54e2c5db7dd0d2ef5f94db10f32deab138261d3d171d4f4bc ;;
    "Linux riscv64")
      asset=linux-riscv64 sha=c62033106d322203c1bdefc0a883354fb958f7e32c3b60fb1d6ac6fab6609a6a ;;
    "Darwin arm64")
      asset=macos-aarch64 sha=03f862277038030a58b875c2d091a3933727669bc1ad1ec77dda90bd15ccf9ab ;;
    "Darwin x86_64")
      asset=macos-x86_64 sha=e9b7faff2c159d5a50d4a14c276f9115931d368df1950e717bca9895276f4797 ;;
    *) fail "this system is not supported: $os $(uname -m)." ;;
  esac
  if [ "$os" = Linux ] && ! command -v systemctl >/dev/null 2>&1 && ! command -v rc-service >/dev/null 2>&1; then
    fail "neither systemd nor OpenRC was found, so EasyTier cannot be started at boot."
  fi

  # "service install" below overwrites a service with the same name. One that
  # this script did not create may be somebody's other network.
  service=$({ systemctl cat easytier.service || cat /etc/init.d/easytier /Library/LaunchDaemons/easytier.plist; } 2>/dev/null || true)
  case $service in
    "" | *"$DIR/"*) ;;
    *) fail "EasyTier already runs here as the service \"easytier\", and this would replace it. If you do not need it, remove it (easytier-cli service uninstall) and run the command again." ;;
  esac

  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  echo "Downloading EasyTier $VERSION..."
  curl -fsSL -o "$tmp/easytier.zip" \
    "https://github.com/EasyTier/EasyTier/releases/download/$VERSION/easytier-$asset-$VERSION.zip" ||
    fail "could not download EasyTier from github.com."
  if command -v sha256sum >/dev/null 2>&1; then
    actual=$(sha256sum "$tmp/easytier.zip" | cut -d ' ' -f 1)
  else
    actual=$(shasum -a 256 "$tmp/easytier.zip" | cut -d ' ' -f 1)
  fi
  [ "$actual" = "$sha" ] || fail "the downloaded file is damaged (checksum mismatch). Nothing was installed."
  unzip -q "$tmp/easytier.zip" -d "$tmp"

  mkdir -p "$DIR"
  for name in easytier-core easytier-cli; do
    # A new file instead of overwriting: a running binary cannot be written to.
    cp "$tmp/easytier-$asset/$name" "$DIR/$name.new"
    chmod 755 "$DIR/$name.new"
    mv -f "$DIR/$name.new" "$DIR/$name"
  done

  set -- --config-server "$link"
  if [ "$os" = Darwin ]; then
    # launchd starts services without HOME, where EasyTier keeps the device id.
    [ -s "$DIR/machine-id" ] || uuidgen >"$DIR/machine-id"
    set -- --machine-id "$(cat "$DIR/machine-id")" "$@"
  fi
  # Prints the link, so its output is shown only when it fails.
  "$DIR/easytier-cli" service install --service-work-dir "$DIR" --core-args "$@" >"$tmp/log" 2>&1 || { cat "$tmp/log" >&2; fail "could not register the service."; }
  # launchd may already have started it, and then "start" reports an error.
  "$DIR/easytier-cli" service start >"$tmp/log" 2>&1 ||
    "$DIR/easytier-cli" service status 2>/dev/null | grep -q "is running" ||
    { cat "$tmp/log" >&2; fail "could not start the service."; }

  echo "Done. Return to the panel: it will ask whether this device is yours."
  if command -v systemctl >/dev/null 2>&1 && systemctl is-active --quiet easytier@default 2>/dev/null; then
    echo
    echo "Attention: EasyTier was installed here before and also runs the service"
    echo "easytier@default. By default it joins a public network anyone can enter."
    echo "If you do not need it: sudo systemctl disable --now easytier@default"
  fi
}

# Everything is in a function, so a download cut in half runs nothing.
main "$@"
