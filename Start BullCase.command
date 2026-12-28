#!/bin/bash
# Double-click on a Mac, or run ./"Start BullCase.command" on Linux.
cd "$(dirname "$0")" || exit 1

check() {
  node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)" >/dev/null 2>&1
}

get_node() {
  local base="https://nodejs.org/dist/latest-v22.x" os arch line hash name
  [ "$(uname -s)" = "Darwin" ] && os=darwin || os=linux
  case "$(uname -m)" in arm64|aarch64) arch=arm64 ;; *) arch=x64 ;; esac
  line=$(curl -fsSL "$base/SHASUMS256.txt" | grep -E "node-v[0-9.]+-$os-$arch\.tar\.gz$") || return 1
  hash=${line%% *}; name=${line##* }
  rm -rf .node .node-download && mkdir -p .node .node-download || return 1
  echo "Downloading ${name%.tar.gz}..."
  curl -fL --progress-bar "$base/$name" -o .node-download/node.tar.gz || return 1
  if command -v shasum >/dev/null; then echo "$hash  .node-download/node.tar.gz" | shasum -a 256 -c - >/dev/null || return 1
  else echo "$hash  .node-download/node.tar.gz" | sha256sum -c - >/dev/null || return 1; fi
  tar -xzf .node-download/node.tar.gz -C .node --strip-components=1 && rm -rf .node-download
}

if ! check; then
  export PATH="$PWD/.node/bin:$PATH"
  if ! check; then
    echo "BullCase needs Node.js, which isn't on this computer yet."
    echo "A private copy from nodejs.org will be saved in this folder. Nothing else is changed."
    if ! get_node || ! check; then
      rm -rf .node .node-download
      echo "The download didn't work. You can install Node.js from https://nodejs.org and try again."
      read -r -p "Press Return to close."
      exit 1
    fi
  fi
fi

node scripts/launch.mjs "$@" || read -r -p "Press Return to close."
