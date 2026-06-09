#!/bin/bash
set -e

export GATEWAY_PORT_START=9001
export GATEWAY_PORT_END=9099
export UPSTREAM=http://127.0.0.1:9010

cd /root/hermes-web-ui
exec npm run dev:server "$@"