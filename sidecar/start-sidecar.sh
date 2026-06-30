#!/usr/bin/env bash
#
# 启动 hermes-cli sidecar 容器。
#
# 设计要点：
#   - 复用 ai-employee-agent 镜像（hermes CLI 自带，不 build 新镜像，磁盘占用 +0）
#   - 挂载与 agent 容器相同的 /root/.hermes 数据卷，保证 profile/sessions 数据一致
#   - 挂载本目录的 cli_server.py（只读），不把脚本烤进镜像
#   - 复用 agent 容器同款 PATH，让 `hermes` 命令可被系统 python3 的 subprocess 找到
#
# 用法：
#   ./start-sidecar.sh                 # 本机默认参数
#   CLI_TOKEN=xxx ./start-sidecar.sh   # 开启鉴权
#
# 可配置环境变量：
#   AGENT_IMAGE      agent 镜像名（不设则按运行时自动选：podman→localhost/ai-employee-agent:latest，docker→ai-employee-agent:latest）
#   HERMES_DATA_DIR  宿主机 .hermes 数据目录（默认 /root/.hermes）
#   SIDECAR_NAME     容器名（默认 hermes-cli-sidecar）
#   NETWORK          加入的容器网络（默认与 agent 同网络 hermes-monica-test_default）
#   CLI_TOKEN        鉴权 token（可选）
#
# 运行时自动识别：优先 podman，没有则用 docker。
#
set -e

# 自动识别容器运行时：优先用 podman，没有则用 docker
if command -v podman >/dev/null 2>&1; then
  RUNTIME=podman
elif command -v docker >/dev/null 2>&1; then
  RUNTIME=docker
else
  echo "ERROR: 既未找到 podman 也未找到 docker，请先安装其一。" >&2
  exit 1
fi

# podman 下镜像名通常带 localhost/ 前缀，docker 下通常不带。
# 用户可通过 AGENT_IMAGE 显式覆盖；否则按运行时给默认值。
if [ -z "${AGENT_IMAGE:-}" ]; then
  if [ "$RUNTIME" = "podman" ]; then
    AGENT_IMAGE="localhost/ai-employee-agent:latest"
  else
    AGENT_IMAGE="ai-employee-agent:latest"
  fi
fi

HERMES_DATA_DIR="${HERMES_DATA_DIR:-/root/.hermes}"
SIDECAR_NAME="${SIDECAR_NAME:-hermes-cli-sidecar}"
NETWORK="${NETWORK:-hermes-monica-test_default}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# 容器内路径固定
HERMES_HOME_INNER="/root/.hermes"
SCRIPT_INNER="/app/cli_server.py"

echo "Using runtime: $RUNTIME"
echo "Starting $SIDECAR_NAME (image=$AGENT_IMAGE, network=$NETWORK, data=$HERMES_DATA_DIR)"

# 若已存在则先删掉，保证可重复执行
$RUNTIME rm -f "$SIDECAR_NAME" >/dev/null 2>&1 || true

$RUNTIME run -d \
  --name "$SIDECAR_NAME" \
  --network "$NETWORK" \
  --restart unless-stopped \
  -e PORT=9100 \
  -e HERMES_BIN=/opt/hermes/.venv/bin/hermes \
  -e HERMES_HOME="$HERMES_HOME_INNER" \
  -e PATH=/opt/hermes/.venv/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
  ${CLI_TOKEN:+-e CLI_TOKEN="$CLI_TOKEN"} \
  -v "$HERMES_DATA_DIR:$HERMES_HOME_INNER" \
  -v "$SCRIPT_DIR/cli_server.py:$SCRIPT_INNER:ro" \
  --entrypoint /opt/hermes/.venv/bin/python3 \
  "$AGENT_IMAGE" \
  "$SCRIPT_INNER"

echo
echo "Container started. Health check:"
sleep 1
$RUNTIME exec "$SIDECAR_NAME" wget -qO- http://127.0.0.1:9100/health 2>/dev/null \
  || $RUNTIME exec "$SIDECAR_NAME" /opt/hermes/.venv/bin/python3 -c "import urllib.request,sys; print(urllib.request.urlopen('http://127.0.0.1:9100/health').read().decode())" 2>/dev/null \
  || echo "(health check skipped — see logs: $RUNTIME logs $SIDECAR_NAME)"

echo
echo "From the web-ui container, reach it at:  http://$SIDECAR_NAME:9100"
echo "Set on web-ui:  HERMES_CLI_ENDPOINT=http://$SIDECAR_NAME:9100"
