'use strict';
/* Local advice for Automatic graphics only, independent of statistics. Battery charge and CPU
   speed say nothing about whether the player chose a power saver or the machine is too hot. */
const fs = require('node:fs/promises');
const { execFile } = require('node:child_process');

const run = (file, args) => new Promise(resolve => {
  execFile(file, args, { timeout: 1200 }, (e, text) => resolve(e ? '' : text.trim()));
});
const read = file => fs.readFile(file, 'utf8').then(text => text.trim(), () => '');
const list = dir => fs.readdir(dir).catch(() => []);

// pmset -g describes the active power source. 0 is Automatic, 1 Low Power, 2 High Power.
function macSaver(text) {
  const mode = /^\s*(?:low)?powermode\s+([012])\s*$/m.exec(text);
  return mode ? mode[1] === '1' : undefined;
}

async function linuxSaver() {
  const command = '/usr/bin/powerprofilesctl';
  const selected = await fs.access(command).then(() => run(command, ['get']), () => '');
  if (['power-saver', 'balanced', 'performance'].includes(selected)) return selected === 'power-saver';
  const profile = await read('/sys/firmware/acpi/platform_profile');
  if (['low-power', 'balanced', 'performance', 'balanced-performance', 'quiet', 'cool'].includes(profile)) return profile === 'low-power';
}

// Use only a machine's own hot and critical trip points. A running fan is normal.
async function linuxThermal(root = '/sys/class/thermal') {
  const zones = (await list(root)).filter(f => /^thermal_zone\d+$/.test(f));
  const sensors = [];
  for (const name of zones) {
    const dir = root + '/' + name;
    for (const field of (await list(dir)).filter(f => /^trip_point_\d+_type$/.test(f))) {
      const type = await read(dir + '/' + field);
      if (type !== 'hot' && type !== 'critical') continue;
      const at = Number(await read(dir + '/' + field.replace(/type$/, 'temp')));
      if (Number.isFinite(at) && at > 0) sensors.push({ file: dir + '/temp', type, at });
    }
  }
  return async () => {
    let state;
    for (const { file, type, at } of sensors) {
      const current = Number(await read(file));
      if (!(current > 0 && Number.isFinite(current))) continue;
      if (current >= at && type === 'critical') return 'critical';
      if (current >= at) state = 'serious';
      else state ??= 'nominal';
    }
    return state;
  };
}

function attach(kit, { mac = () => run('/usr/bin/pmset', ['-g']).then(macSaver), linux = linuxSaver, sensors = linuxThermal } = {}) {
  const { os, helper, powerMonitor, systemPreferences, win, app } = kit;
  if (os === 'windows' && !helper?.energySaver) return;
  const state = {};
  let stopped = false, busy = false, again = false, subscription;
  let heat, rescanAt = 0;
  kit.caps.push('power');
  kit.on('device.now', (_, answer) => answer?.ok({ ...state }));
  const tell = () => kit.send('device.power', { ...state });
  kit.on('app.hello', tell);
  const update = (key, value) => {
    // After sleep the old profile or a hot sensor can be gone. Withdraw that advice
    // so Automatic can recover. Leave a machine that never reported a signal alone.
    if (value == null && key === 'lowPower' && state.lowPower) value = false;
    if (value == null && key === 'thermal' && ['serious', 'critical'].includes(state.thermal)) value = 'nominal';
    if (stopped || value == null || value === state[key]) return false;
    state[key] = value;
    return true;
  };
  const thermal = value => update('thermal', ['nominal', 'fair', 'serious', 'critical'].includes(value) ? value : null);
  // Wake can replace one reason for reducing quality with another. Publish the pair together.
  const report = (temperature, saver) => {
    const changed = thermal(temperature);
    if (update('lowPower', saver) || changed) tell();
  };
  const refresh = async () => {
    if (stopped) return;
    if (busy) { again = true; return; }
    busy = true;
    try {
      if (os === 'macos') {
        const saver = await mac();
        report(powerMonitor.getCurrentThermalState(), saver);
      } else if (os === 'windows') {
        if (update('lowPower', helper.energySaver())) tell();
      } else {
        if (!heat || Date.now() >= rescanAt) {
          rescanAt = Date.now() + 60000;
          heat = await sensors();
        }
        const [temperature, saver] = await Promise.all([heat(), linux()]);
        report(temperature, saver);
      }
    } catch { /* no signal this time */ }
    finally { busy = false; if (again) { again = false; refresh(); } }
  };
  if (os === 'macos') {
    powerMonitor.on('thermal-state-change', ({ state }) => { if (thermal(state)) tell(); });
    try { subscription = systemPreferences.subscribeLocalNotification('NSProcessInfoPowerStateDidChangeNotification', refresh); } catch { /* polling still works */ }
  }
  powerMonitor.on('resume', () => { rescanAt = 0; refresh(); });
  for (const event of ['on-ac', 'on-battery']) powerMonitor.on(event, refresh);
  win.on('focus', refresh);
  // Low Power Mode can change without a power-source change. Only check while playing.
  const timer = setInterval(() => {
    if (!win.isDestroyed() && (win.isFocused() || kit.screen === 'race')) refresh();
  }, os === 'windows' ? 2000 : os === 'linux' ? 10000 : 30000);
  timer.unref();
  app.on('will-quit', () => {
    stopped = true;
    clearInterval(timer);
    if (subscription != null) systemPreferences.unsubscribeLocalNotification(subscription);
  });
  refresh();
}

module.exports = { attach, macSaver, linuxThermal };
