#!/bin/bash
# 查看所有角色的网关状态和实际端口

echo " Profile      Gateway    Port    Active"
echo " ─────────────────────────────────────────"

active=$(hermes profile list 2>/dev/null | grep "^◆" | awk '{print $2}')

for profile in ~/.hermes/profiles/*/; do
  name=$(basename "$profile")
  config="$profile/config.yaml"

  # 读取端口
  port=$(grep -A3 "api_server:" "$config" 2>/dev/null | grep "port:" | awk '{print $2}')
  [ -z "$port" ] && port="-"

  # 读取网关状态
  status=$(grep "^Gateway:" <<< "$(hermes profile show "$name" 2>/dev/null)" | awk '{print $2}')
  [ -z "$status" ] && status="unknown"

  # 判断是否活跃
  marker=""
  if [ "$name" = "$active" ]; then
    marker=" ◀"
  fi

  echo " $name  $status  :$port$marker"
done