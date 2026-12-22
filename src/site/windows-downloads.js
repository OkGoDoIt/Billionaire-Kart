// Only the download guide reads this file. The desktop updater has separate,
// signature-checked native feeds. No URL or filename comes from the manifest.
export const channel = 'codex/windows-downloads';
export const repository = 'OkGoDoIt/Billionaire-Kart';
export const manifestURL = 'https://raw.githubusercontent.com/' + repository + '/refs/heads/' + channel + '/current.json';
export const architectures = ['universal', 'x64', 'arm64'];

export function releaseAssets(record) {
  const { build, version, commit, signature, files } = record;
  if (!Number.isSafeInteger(build) || build < 1 || typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version) ||
      typeof commit !== 'string' || !/^[a-f0-9]{40}$/.test(commit) || signature !== 'unsigned' ||
      !files || Object.keys(files).length !== architectures.length) throw Error('Invalid Windows release');
  const tag = 'windows-v' + version + '-' + build + '-' + commit.slice(0,12);
  return architectures.map(arch => {
    const { size, sha256 } = files[arch] || {};
    if (!Number.isSafeInteger(size) || size < 1 || typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(sha256))
      throw Error('Invalid Windows file for ' + arch);
    const name = 'Billionaire-Kart-Setup' + (arch === 'x64' ? '' : '-' + arch) + '.exe';
    const url = 'https://github.com/' + repository + '/releases/download/' + tag + '/' + name;
    return { build, version, commit, signature, arch, size, sha256, tag, name, url };
  });
}

// A failed request, a cached older manifest or an incomplete set leaves all
// three static links intact. Never switch the target of a click in progress.
export async function refreshWindowsDownloads(links) {
  try {
    const response = await fetch(manifestURL, {
      credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return;
    const assets = releaseAssets(await response.json());
    const changes = assets.map(file => {
      const link = links.find(a => a.dataset.arch === file.arch);
      const current = link?.href.match(/\/windows-v\d+\.\d+\.\d+-(\d+)-[a-f0-9]{12}\//);
      const label = link?.querySelector('.win-size');
      if (!label || !current || file.build <= Number(current[1]) || link.download !== file.name ||
          !link.isConnected || link.matches(':focus, :active')) throw Error('Keep current Windows links');
      return { link, label, file };
    });
    for (const {link, label, file} of changes) {
      link.href = file.url;
      label.textContent = '· ' + Math.ceil(file.size / 1e6) + ' MB';
    }
  } catch { /* The verified links in the HTML work independently of GitHub's metadata host. */ }
}
