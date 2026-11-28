#!/usr/bin/env bash
# Runs a command; on failure, shows the end of its output as a GitHub annotation.
log="$(mktemp)"
"$@" 2>&1 | tee "$log"
status=${PIPESTATUS[0]}
if [ "$status" -ne 0 ]; then
  msg="$(tail -n 60 "$log" | tr -d '\r' | sed 's/%/%25/g' | awk '{printf "%s%%0A", $0}')"
  echo "::error title=Command failed::$msg"
fi
exit "$status"
