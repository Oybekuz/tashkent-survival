#!/bin/sh
# Start the game (Linux and macOS): ./start.sh     (Windows: start.cmd)
# Checks what is needed, downloads the game files on the first run, builds and starts the server.
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "PROBLEM: Node.js is not installed (version 20 or newer is needed)."
  echo ""
  if [ "$(uname)" = Darwin ]; then
    echo "  brew install node        (or the LTS installer from https://nodejs.org)"
  else
    echo "  Install the LTS version from https://nodejs.org, for example on Ubuntu / Debian:"
    echo "    curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -"
    echo "    sudo apt-get install -y nodejs"
  fi
  echo ""
  echo "Then open a new terminal and run ./start.sh again."
  exit 2
fi
exec node tools/start.mjs "$@"
