#!/usr/bin/env bash
set -euo pipefail
echo "Building Drasi Server and plugins from source; see ../../README.md#getting-drasi-server."
exec python3 "$(dirname "$0")/demo.py" build "$@"
