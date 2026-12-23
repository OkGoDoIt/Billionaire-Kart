'use strict';
// Windows validates Authenticode against its trust store. Keep the paths out of command
// text. Certificate renewals may change the thumbprint while preserving the publisher.
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const path = require('node:path');

async function signatures(app, setup) {
  if (process.platform !== 'win32') throw new Error('Windows is required to verify Authenticode');
  const powershell = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const check = `
    $ErrorActionPreference = 'Stop'
    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
    $results = foreach ($file in @($env:BK_VERIFY_APP, $env:BK_VERIFY_SETUP)) {
      $sig = Get-AuthenticodeSignature -LiteralPath $file
      $v = [System.Diagnostics.FileVersionInfo]::GetVersionInfo($file)
      [PSCustomObject]@{
        version = (@($v.FileMajorPart, $v.FileMinorPart, $v.FileBuildPart, $v.FilePrivatePart) -join '.')
        name = $v.OriginalFilename
        unsigned = ($sig.Status -eq 'NotSigned')
        valid = ($sig.Status -eq 'Valid' -and $sig.SignatureType -eq 'Authenticode')
        timestamped = ($null -ne $sig.TimeStamperCertificate)
        publisher = $sig.SignerCertificate.Subject
      }
    }
    ConvertTo-Json -InputObject $results -Compress
  `;
  const { stdout } = await promisify(execFile)(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', check], {
    windowsHide: true, timeout: 300000,   // starting it can take a minute on a PC that is busy drawing
    env: { ...process.env, BK_VERIFY_APP: app, BK_VERIFY_SETUP: setup },
  });
  return JSON.parse(stdout);
}

/* May this installer replace this app? A signed app takes only a signed, timestamped installer from its own publisher. An
   unsigned one has no publisher to go by: there the size and the sha256 of the build that GitHub Actions tested have decided
   already (win-update.js), so an unsigned installer will do, and so will the first signed one. A broken signature never does. */
async function verifyUpdate(app, setup, expected, read = signatures) {
  const [installed, update] = await read(app, setup), whole = sig => sig?.valid === true && sig.timestamped === true && !!sig.publisher;
  const signed = whole(installed);
  if (!signed && installed?.unsigned !== true) throw new Error('The installed app has a broken signature');
  if (!whole(update) && (signed || update?.unsigned !== true)) throw new Error('Expected an installer with a valid, timestamped Windows signature');
  if (signed && update.publisher !== installed.publisher) throw new Error('The publisher differs from the installed app');
  // Check the file's own resource, even when the bytes were downloaded under a different filename. Inno Setup fills its texts up
  // with spaces to a fixed length.
  if (update.version !== expected.version || update.name?.trimEnd() !== expected.name)
    throw new Error(`The installer does not match the release version or architecture: ${update.name?.trimEnd()} ${update.version}`);
}

module.exports = { verifyUpdate };
