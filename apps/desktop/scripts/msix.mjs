#!/usr/bin/env node
/* The package for the Microsoft Store, on Windows with the Windows SDK, which GitHub's runners have:
     BK_STORE=microsoft node scripts/msix.mjs <x64|arm64> [--test]     -> out/Billionaire-Kart-<arch>.msix
   It holds the store edition of the game (docs/native/app-store-edition.md), which never updates itself: a game from the
   Store may be updated only by the Store. Microsoft signs it there. The name and the publisher come from Partner Center
   (Product identity), once the owner has reserved the name:
     BK_MSIX_NAME       Package/Identity/Name              such as 12345OkGoDoIt.BillionaireKart
     BK_MSIX_PUBLISHER  Package/Identity/Publisher         such as CN=01234567-89AB-…
     BK_MSIX_BY         Package/Properties/PublisherDisplayName
   --test signs with a certificate made for it, so that this computer can install it (CI only). */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCatalogs } from '../../../tools/i18n/native.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), DESKTOP = join(HERE, '..'), OUT = join(DESKTOP, 'out');
const env = process.env, TEST = process.argv.includes('--test'), arch = process.argv[2];
const NAME = 'Billionaire Kart', SITE = 'billionaire-kart.okgodoit.com';
const xml = s => String(s).replace(/[<>&"']/g, c => `&#${c.charCodeAt(0)};`);

export function descriptions(catalogs) {
  const source = 'A parody party kart racer';
  const out = { 'en-US':source };
  for (const [tag, words] of Object.entries(catalogs)) if (words[source]) out[tag] = words[source];
  return out;
}

export function manifest({ name, publisher, by, version, arch, host = SITE, languages = ['en-US'] }) {
  return `<?xml version="1.0" encoding="utf-8"?>
<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10" xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10"
  xmlns:uap3="http://schemas.microsoft.com/appx/manifest/uap/windows10/3" xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"
  IgnorableNamespaces="uap uap3 rescap">
  <Identity Name="${xml(name)}" Publisher="${xml(publisher)}" Version="${version}" ProcessorArchitecture="${arch}" />
  <Properties>
    <DisplayName>${NAME}</DisplayName>
    <PublisherDisplayName>${xml(by)}</PublisherDisplayName>
    <Logo>assets\\StoreLogo.png</Logo>
  </Properties>
  <Dependencies>
    <TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.17763.0" MaxVersionTested="10.0.26100.0" />
  </Dependencies>
  <Resources>${languages.map(tag => '<Resource Language="' + xml(tag) + '" />').join('')}</Resources>
  <Applications>
    <Application Id="BillionaireKart" Executable="${NAME}.exe" EntryPoint="Windows.FullTrustApplication">
      <uap:VisualElements DisplayName="${NAME}" Description="ms-resource:Description" BackgroundColor="transparent" Square150x150Logo="assets\\Square150x150Logo.png" Square44x44Logo="assets\\Square44x44Logo.png" />
      <Extensions>
        <uap:Extension Category="windows.protocol"><uap:Protocol Name="bkart"><uap:DisplayName>${NAME}</uap:DisplayName></uap:Protocol></uap:Extension>
        <uap3:Extension Category="windows.appUriHandler"><uap3:AppUriHandler><uap3:Host Name="${host}" /></uap3:AppUriHandler></uap3:Extension>
      </Extensions>
    </Application>
  </Applications>
  <Capabilities>
    <Capability Name="internetClient" />
    <rescap:Capability Name="runFullTrust" />
    <DeviceCapability Name="webcam" />
  </Capabilities>
</Package>
`;
}

/** Four numbers, the last one 0, which the Store keeps for itself. The build number goes into the third, below 65536. */
export function storeVersion(version, build) {
  const [a, b] = version.split('.');
  if (!(+build > 0 && +build < 65536)) throw new Error('build number ' + build);
  return `${a}.${b}.${build}.0`;
}

function sdkTool(name) {
  const root = join(env['ProgramFiles(x86)'] || '', 'Windows Kits', '10', 'bin'), host = process.arch === 'arm64' ? 'arm64' : 'x64';
  const found = existsSync(root) ? readdirSync(root).filter(v => /^10\./.test(v)).sort((p, q) => q.localeCompare(p, 'en', { numeric: true })).map(v => join(root, v, host, name)).find(f => existsSync(f)) : null;
  if (!found) throw new Error(`no ${name}: the Windows SDK is needed`);
  return found;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.platform !== 'win32' || !['x64', 'arm64'].includes(arch) || env.BK_STORE !== 'microsoft') { console.error('usage, on Windows: BK_STORE=microsoft node scripts/msix.mjs <x64|arm64> [--test]'); process.exit(2); }
  const id = { name: env.BK_MSIX_NAME, publisher: env.BK_MSIX_PUBLISHER, by: env.BK_MSIX_BY || 'OkGoDoIt' };
  if (TEST) Object.assign(id, { name: 'OkGoDoIt.BillionaireKartTest', publisher: 'CN=Billionaire Kart Test' });
  if (!id.name || !id.publisher) { console.error('msix: BK_MSIX_NAME and BK_MSIX_PUBLISHER are in Partner Center, under Product identity'); process.exit(2); }
  const run = (file, args, more) => execFileSync(file, args, { stdio: 'inherit', cwd: DESKTOP, ...more });
  const own = { env: { ...env, BK_EDITION: 'store' } };
  run(process.execPath, [join(DESKTOP, 'build-game.mjs')], own);
  run(process.execPath, [join(HERE, 'package.mjs'), 'win', arch, '--skip-game'], own);
  const dir = join(OUT, `${NAME}-win32-${arch}`), pkg = JSON.parse(readFileSync(join(DESKTOP, 'package.json'), 'utf8'));
  const build = execFileSync('git', ['rev-list', '--count', 'HEAD'], { cwd: DESKTOP, encoding: 'utf8' }).trim();
  cpSync(join(DESKTOP, 'icons', 'msix'), join(dir, 'assets'), { recursive: true });
  // Index just this package's labels. Do not scan Chromium or the web game as
  // Windows resources. Keep all labels in a single PRI for offline installs.
  const texts = descriptions(readCatalogs()), source = join(OUT, '.strings-' + arch);
  rmSync(source, { recursive:true, force:true });
  for (const [tag, Description] of Object.entries(texts)) {
    const directory = join(source, 'Strings', tag);
    mkdirSync(directory, { recursive:true });
    writeFileSync(join(directory, 'Resources.resjson'), JSON.stringify({ Description }));
  }
  const appx = join(dir, 'AppxManifest.xml');
  writeFileSync(appx, manifest({ ...id, version: storeVersion(pkg.version, build), arch, languages:Object.keys(texts) }));
  run(sdkTool('makepri.exe'), ['new', '/cf', join(HERE, 'priconfig.xml'), '/pr', source,
    '/mn', appx, '/of', join(dir, 'resources.pri'), '/o']);
  const file = join(OUT, `Billionaire-Kart-${arch}.msix`);
  rmSync(file, { force: true });
  run(sdkTool('makeappx.exe'), ['pack', '/o', '/d', dir, '/p', file]);
  if (TEST) {
    const pfx = join(OUT, 'test.pfx');
    run('powershell', ['-NoProfile', '-Command', `$c = New-SelfSignedCertificate -Type Custom -Subject '${id.publisher}' -KeyUsage DigitalSignature -FriendlyName test -CertStoreLocation Cert:\\CurrentUser\\My -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.3','2.5.29.19={text}'); $p = ConvertTo-SecureString test -Force -AsPlainText; Export-PfxCertificate -Cert $c -FilePath '${pfx}' -Password $p | Out-Null; Import-PfxCertificate -FilePath '${pfx}' -Password $p -CertStoreLocation Cert:\\LocalMachine\\TrustedPeople | Out-Null`]);
    run(sdkTool('signtool.exe'), ['sign', '/fd', 'SHA256', '/a', '/f', pfx, '/p', 'test', file]);
    rmSync(pfx, { force: true });
  }
  console.log(`msix: ${file}, version ${storeVersion(pkg.version, build)}${TEST ? ', signed for this computer alone' : ', not signed: the Store does that'}`);
}
