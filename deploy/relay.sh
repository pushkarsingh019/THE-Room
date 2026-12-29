#!/bin/bash
# The relay for calls (coturn), as compose.yaml starts it. A call goes straight from one device to the other when it can;
# when the two networks do not allow that, it goes through here. What passes is encrypted from device to device.
set -euo pipefail

# The address the two of them reach this computer at: what the room's name leads to, unless that was said (over Tailscale).
outside="${RELAY_ADDRESS:-}"
until [ -n "$outside" ]; do
  outside="$(getent ahostsv4 "$ROOM_ADDRESS" | awk 'NR == 1 { print $1 }')" || true
  [ -n "$outside" ] || { echo "the name $ROOM_ADDRESS leads nowhere yet; looking again in 10 seconds"; sleep 10; }
done
# In here it has another one, in a network that Docker made. Whoever may use the relay can reach that one address and no other.
here="$(hostname -i | cut -d ' ' -f 1)"
echo "relay for $ROOM_ADDRESS at $outside"

cat > /tmp/turnserver.conf <<CONF
listening-port=3478
relay-ip=$here
external-ip=$outside/$here
min-port=49160
max-port=50159
use-auth-secret
static-auth-secret=$RELAY_SECRET
realm=room
fingerprint
no-tls
no-multicast-peers
no-tcp-relay
# only ever pass a call from one side of the relay to the other, never to anything else on this computer or its networks
denied-peer-ip=0.0.0.0-255.255.255.255
denied-peer-ip=::-ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff
allowed-peer-ip=$here
simple-log
log-file=stdout
pidfile=/tmp/turnserver.pid
CONF
chmod 600 /tmp/turnserver.conf
exec turnserver -c /tmp/turnserver.conf
