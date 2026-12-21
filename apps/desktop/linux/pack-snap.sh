#!/bin/bash
# Only on a disposable, native Ubuntu runner. Snapcraft installs build dependencies on it.
set -euo pipefail
cd "${1:?Expected a generated Snapcraft project directory}"
sudo /snap/bin/snapcraft prime --destructive-mode
# ANGLE opens the Vulkan loader beside Electron. The GNOME extension deletes dangling
# links during prime, and gpu-2404 only gets mounted at run time, so link it here.
sudo ln -sfn "../gpu-2404/usr/lib/$(uname -m)-linux-gnu/libvulkan.so.1" prime/app/libvulkan.so.1
sudo /snap/bin/snapcraft pack prime
