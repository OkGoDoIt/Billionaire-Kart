'use strict';
// Windows validates Authenticode against its trust store. Keep the paths out of command
// text. Certificate renewals may change the thumbprint while preserving the publisher.
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const path = require('node:path');

async function signatures(app, setup, helper) {
  if (process.platform !== 'win32') throw new Error('Windows is required to verify Authenticode');
  const powershell = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const check = `
    $ErrorActionPreference = 'Stop'
    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
    $files = @($env:BK_VERIFY_APP, $env:BK_VERIFY_SETUP)
    if ($env:BK_VERIFY_HELPER) { $files += $env:BK_VERIFY_HELPER }
    $results = foreach ($file in $files) {
      $sig = Get-AuthenticodeSignature -LiteralPath $file
      $v = [System.Diagnostics.FileVersionInfo]::GetVersionInfo($file)
      [PSCustomObject]@{
        version = (@($v.FileMajorPart, $v.FileMinorPart, $v.FileBuildPart, $v.FilePrivatePart) -join '.')
        name = $v.OriginalFilename
        valid = ($sig.Status -eq 'Valid' -and $sig.SignatureType -eq 'Authenticode')
        timestamped = ($null -ne $sig.TimeStamperCertificate)
        publisher = $sig.SignerCertificate.Subject
      }
    }
    ConvertTo-Json -InputObject $results -Compress
  `;
  const { stdout } = await promisify(execFile)(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', check], {
    windowsHide: true, timeout: 60000, env: { ...process.env, BK_VERIFY_APP: app, BK_VERIFY_SETUP: setup, BK_VERIFY_HELPER: helper || '' },
  });
  return JSON.parse(stdout);
}

async function verifyUpdate(app, setup, expected, read = signatures) {
  const [installed, update, helper] = await read(app, setup, expected.helper);
  for (const sig of expected.helper ? [installed, update, helper] : [installed, update]) {
    if (sig?.valid !== true || sig.timestamped !== true || !sig.publisher)
      throw new Error('Expected valid, timestamped Windows signatures on every checked binary');
    if (sig.publisher !== installed.publisher) throw new Error('The publisher differs from the installed app');
  }
  // Check the signed resource, even when the bytes were downloaded under a different filename.
  if (update.version !== expected.version || update.name !== expected.name)
    throw new Error('Signed installer does not match the release version or architecture');
  return { publisher: installed.publisher, app: installed, setup: update };
}

module.exports = { verifyUpdate };
