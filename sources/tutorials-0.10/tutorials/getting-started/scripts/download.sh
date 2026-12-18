#!/usr/bin/env bash
# Copyright 2026 The Drasi Authors. Licensed under the Apache License, Version 2.0.
set -euo pipefail
echo "Building Drasi Server and this tutorial's plugins from the local sources."
exec python3 "$(dirname "$0")/demo.py" build "$@"
