#!/usr/bin/env bash
# Runs a command in one of N shared slots, so parallel workers do not overload the GPU or the network:
#   tools/slot.sh gpu  node tools/cshot.mjs out.jpg "kit.html?..."      (2 slots: renders, puppeteer, game pages)
#   tools/slot.sh pano node tools/pano.mjs out.jpg 69.27 41.31 90        (3 slots: street panoramas, satellite)
# Waits until a slot is free. Locks live in /tmp/tashkent-slots.
set -u
kind=$1; shift
case $kind in gpu) n=2 ;; pano) n=3 ;; *) n=1 ;; esac
dir=/tmp/tashkent-slots; mkdir -p "$dir"
while :; do
  for ((i = 0; i < n; i++)); do
    exec {fd}>"$dir/$kind.$i"
    if flock -n "$fd"; then "$@"; rc=$?; flock -u "$fd"; exec {fd}>&-; exit $rc; fi
    exec {fd}>&-
  done
  sleep 2
done
