#!/usr/bin/env bash
set -e

podman stop hermes-webui-test
podman rm hermes-webui-test
podman run -d \
  --name hermes-webui-test \
  --user root \
  --network=host \
  -e PORT=9000 \
  -e UPSTREAM=http://127.0.0.1:8642 \
  -e HERMES_HOME=/root/.hermes \
  -e HERMES_BIN=/usr/local/bin/hermes \
  -e HERMES_GATEWAY_AUTOSTART=0 \
  -e DATA_DIR=/root/.hermes-web-ui/data \
  -e UPLOAD_DIR=/root/.hermes-web-ui/upload \
  -e AUTH_DISABLED=1 \
  -e NODE_ENV=production \
  -v /usr/local/bin/hermes:/usr/local/bin/hermes:ro \
  -v /root/project/hermes-web-ui/dist:/app/dist:ro \
  -v /root/.hermes:/root/.hermes \
  -v /root/.hermes-web-ui:/root/.hermes-web-ui \
  -v /usr/local/lib/hermes-agent:/usr/local/lib/hermes-agent:ro \
  localhost/hermes-web-ui-local:latest

echo "Container rebuilt successfully!"
