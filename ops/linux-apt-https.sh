#!/usr/bin/env bash
# Owner runs this ONCE from the checkout. No package hosting, deployment or APT signing.
set -euo pipefail
cd "$(dirname "$0")"
name=billionaire-kart-apt.okgodoit.com
server=178.128.11.103
pin="$PWD/site-deploy/known_hosts"
ssh-keygen -F "$server" -f "$pin" >/dev/null
echo 'Checking the existing nginx and Certbot setup for the Linux archive.'
ssh -T -o BatchMode=yes -o ConnectTimeout=12 -o StrictHostKeyChecking=yes \
  -o UpdateHostKeys=no -o UserKnownHostsFile="$pin" -o ForwardAgent=no \
  -o ClearAllForwardings=yes "root@$server" 'python3 -' <<'REMOTE'
import fcntl, os, re, subprocess, tempfile
from pathlib import Path

site = 'billionaire-kart-apt'
domain = site + '.okgodoit.com'
config = Path('/etc/nginx/sites-available') / site
enabled = Path('/etc/nginx/sites-enabled') / site
webroot = Path('/var/lib/letsencrypt')
le = Path('/etc/letsencrypt')
cert = le / 'live' / site
acme = 'acme-v02.api.letsencrypt.org/directory'

def require(ok, message):
    if not ok:
        raise SystemExit(message)

def run(*args):
    return subprocess.run(args, check=True, stdout=subprocess.DEVNULL)

http = f'''# Billionaire Kart APT. Managed by ops/linux-apt-https.sh.
server {{
    listen 80;
    listen [::]:80;
    server_name {domain};
    location ^~ /.well-known/acme-challenge/ {{ root {webroot}; }}
    location / {{ return 404; }}
}}
'''
https = http + f'''
server {{
    listen 443 ssl;
    listen [::]:443 ssl;
    server_name {domain};
    ssl_certificate {cert}/fullchain.pem;
    ssl_certificate_key {cert}/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    server_tokens off;
    add_header Cache-Control "no-store" always;
    return 404;
}}
'''

def state():
    require(not config.is_symlink(), 'Unexpected nginx configuration link. Stopped.')
    if not config.exists():
        require(not os.path.lexists(enabled), 'A different nginx entry exists. Stopped.')
        return None
    require(enabled.is_symlink() and enabled.readlink() == config, 'Unexpected nginx entry. Stopped.')
    value = config.read_text()
    require(value in (http, https), 'Preserving existing custom nginx configuration. Stopped.')
    return value

def write(value):
    with tempfile.TemporaryDirectory(dir=config.parent) as directory:
        tmp = Path(directory) / site
        tmp.write_text(value)
        tmp.chmod(0o644)
        tmp.replace(config)

def reload_nginx():
    result = subprocess.run(['nginx', '-t'], capture_output=True, text=True)
    require(result.returncode == 0 and ('conflicting server name "' + domain + '"') not in result.stderr,
            'nginx configuration check failed. No reload attempted.')
    run('systemctl', 'reload', 'nginx')

def activate(value):
    # Use the shared lock only around nginx. Certbot hooks take this same lock.
    with open('/run/lock/side-projects-nginx.lock', 'a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        old = state()
        if old == value:
            return
        require(old != https, 'Refusing to replace a working HTTPS entry with HTTP.')
        linked = False
        try:
            write(value)
            if old is None:
                enabled.symlink_to(config)
                linked = True
            reload_nginx()
        except BaseException:
            if linked:
                enabled.unlink()
            if old is None:
                config.unlink(missing_ok=True)
            else:
                write(old)
            raise

run('systemctl', 'is-active', '--quiet', 'nginx')
run('systemctl', 'is-active', '--quiet', 'certbot.timer')
require(os.access(le / 'renewal-hooks/deploy/20-nginx', os.X_OK), 'Missing existing nginx renewal hook.')
require((webroot / '.well-known/acme-challenge').is_dir(), 'Missing existing Certbot challenge directory.')
current = state()
if not (cert / 'fullchain.pem').is_file():
    require(current != https and not any(os.path.lexists(p) for p in
            (cert, le / 'archive' / site, le / 'renewal' / (site + '.conf'))),
            'Incomplete certificate configuration. Stopped.')
    # Reuse the game's existing production registration. Never accept terms or create an account.
    renewal = (le / 'renewal/billionaire-kart.conf').read_text()
    account = re.search(r'(?m)^account\s*=\s*([0-9a-f]{32})\s*$', renewal)
    require(account and (le / 'accounts' / acme / account[1] / 'regr.json').is_file(),
            'Existing production ACME account not found. Stopped.')
    activate(http)
    print('Requesting the certificate for ' + domain + ' only.', flush=True)
    run('certbot', 'certonly', '--non-interactive', '--server', 'https://' + acme,
        '--account', account[1], '--webroot', '-w', str(webroot),
        '--cert-name', site, '-d', domain, '--key-type', 'ecdsa')

run('openssl', 'x509', '-in', str(cert / 'fullchain.pem'), '-checkend', '0', '-noout')
names = subprocess.check_output(['openssl', 'x509', '-in', str(cert / 'fullchain.pem'),
                                 '-noout', '-ext', 'subjectAltName'], text=True)
require(re.findall(r'DNS:([^,\s]+)', names) == [domain], 'Unexpected certificate names. Stopped.')
activate(https)
REMOTE

# Use the host's exact addresses while DNS caches expire. curl checks the public certificate.
for address in "$server" '[2604:a880:2:d1:0:1:a2e6:d001]'; do
  verified=no
  status=000
  for _ in 1 2 3 4 5; do
    if status=$(curl -q --silent --show-error --max-time 8 --resolve "$name:443:$address" \
        --output /dev/null --write-out '%{http_code}' "https://$name/dists/stable/InRelease") &&
        [[ "$status" == 404 ]]; then verified=yes; break; fi
    sleep 1
  done
  if [[ "$verified" != yes ]]; then
    echo "HTTPS check incomplete on $address (HTTP $status)." >&2
    exit 1
  fi
done
echo 'HTTPS verified. Linux downloads and feeds remain off.'
