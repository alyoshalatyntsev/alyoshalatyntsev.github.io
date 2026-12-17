#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
work="$(mktemp -d -t listen-mac)"
trap 'rm -rf -- "$work"' EXIT
name="Listen Broadcast.app"
dest="${LISTEN_INSTALL_DIR:-$HOME/Applications}/$name"
app="$work/$name"
if [[ -e "$dest" && "$(/usr/bin/plutil -extract CFBundleIdentifier raw "$dest/Contents/Info.plist")" != "io.github.alyoshalatyntsev.listen-spotify" ]]; then
  echo "Another app already uses $dest"
  exit 1
fi
mkdir -p "$app/Contents/MacOS"
cp Info.plist "$app/Contents/"
xcrun swiftc -O -swift-version 5 -target "$(uname -m)-apple-macosx13.0" -module-cache-path "$work/modules" ListenBroadcast.swift -o "$app/Contents/MacOS/ListenBroadcast"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
"$app/Contents/MacOS/ListenBroadcast" --check
mkdir -p "$(dirname "$dest")"
ditto "$app" "$dest"
if [[ "${LISTEN_BUILD_ONLY:-0}" != "1" ]]; then
  /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$dest"
fi
echo "Installed $dest"
