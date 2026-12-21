#!/bin/bash
HERE="$(cd "$(dirname "$0")" && pwd)"
DATA="$HOME/Library/Application Support/Pox Nora Tracker"
mkdir -p "$DATA"
case "$(uname -m)" in
  arm64) NODE="$HERE/runtime/arm64/node" ;;
  *) NODE="$HERE/runtime/x64/node" ;;
esac
nohup "$NODE" --disable-warning=ExperimentalWarning "$HERE/app/src/app/launch.ts" >> "$DATA/tracker.log" 2>&1 &
