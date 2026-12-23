# The Node that the publisher is prepared with and runs on, for prepare.sh and enable.sh. It is nvm's and not Homebrew's: an update of
# any other formula can leave a Homebrew Node without one of its libraries, and then nothing starts.
node_bin="$HOME/.nvm/versions/node/v24.14.1/bin"
if ! "$node_bin/node" --version >/dev/null 2>&1; then
  echo "No working Node at $node_bin. Install it with: nvm install 24.14.1" >&2
  exit 1
fi
