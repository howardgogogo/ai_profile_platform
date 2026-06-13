#!/usr/bin/env bash
# List all Hermes profiles and their gateway status (port from config.yaml, not running process).

HERMES_BASE="${HERMES_HOME:-$HOME/.hermes}"
PROFILES_DIR="$HERMES_BASE/profiles"

if [ ! -d "$PROFILES_DIR" ]; then
  echo "Profiles directory not found: $PROFILES_DIR"
  exit 1
fi

# Get port from profile's config.yaml
get_profile_port() {
  local profile_dir="$1"
  local config_file="$profile_dir/config.yaml"
  if [ -f "$config_file" ]; then
    local port=$(grep -A2 "api_server:" "$config_file" 2>/dev/null | grep "port:" | awk '{print $2}' | head -1)
    if [ -n "$port" ]; then
      echo "$port"
      return
    fi
  fi
  echo "-"
}

# Build map: profile_name -> port from config.yaml
declare -A PROFILE_PORTS

for profile_dir in "$PROFILES_DIR"/*/; do
  name=$(basename "$profile_dir")
  [ "$name" = "default" ] && continue
  PROFILE_PORTS["$name"]=$(get_profile_port "$profile_dir")
done

# Check if profile's gateway is running by looking for its PID file
is_running() {
  local profile_dir="$1"
  [ -f "$profile_dir/gateway.pid" ] && return 0 || return 1
}

printf "%-20s %-12s %s\n" "PROFILE" "PORT" "STATUS"
printf "%-20s %-12s %s\n" "-------" "----" "------"

for profile_dir in "$PROFILES_DIR"/*/; do
  name=$(basename "$profile_dir")
  [ "$name" = "default" ] && continue

  port="${PROFILE_PORTS[$name]:--}"
  if is_running "$profile_dir"; then
    printf "%-20s %-12s %s\n" "$name" "$port" "running"
  else
    printf "%-20s %-12s %s\n" "$name" "$port" "stopped"
  fi
done
