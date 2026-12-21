#!/bin/bash
PID_FILE="$HOME/Library/Application Support/Pox Nora Tracker/tracker.pid"
[ -f "$PID_FILE" ] && kill "$(cat "$PID_FILE")" 2>/dev/null
exit 0
