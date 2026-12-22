// Android 16 examples. Only a throwaway AVD with its own SDK preferences,
// no network, no account, and a private adb port can be used by this tool.
// Each picture is an unmodified Android screenshot. Measure its own controls
// so that the webpage can crop it and frame the right action in every locale.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { takeSlot } from '../slot.mjs';

const languages = {
  vi:'vi-VN', es:'es-US', fr:'fr-FR', 'zh-Hans':'zh-Hans-CN', 'zh-Hant':'zh-Hant-TW',
  th:'th-TH', ru:'ru-RU', 'pt-BR':'pt-BR', ar:'ar-EG', de:'de-DE', it:'it-IT', pl:'pl-PL',
  ja:'ja-JP', ko:'ko-KR', tr:'tr-TR', uk:'uk-UA', hi:'hi-IN', id:'id-ID'
};
const tags=process.argv.length>2 ? process.argv.slice(2) : Object.keys(languages);
for (const tag of tags) assert.ok(Object.hasOwn(languages,tag), 'No Android locale for '+tag);
const release=JSON.parse(readFileSync('download/android.json'));
assert.match(release.name,/^BillionaireKart-[.\d]+\.apk$/);
const apk='download/'+release.name;
assert.equal(createHash('sha256').update(readFileSync(apk)).digest('hex'),release.sha256);
const sdk=process.env.ANDROID_HOME;
assert.ok(sdk,'Set ANDROID_HOME to the SDK containing the Android 16 Google APIs image');
const output=resolve(process.env.BK_ANDROID_SHOTS || 'download/android/steps/16');
await takeSlot('Android installation pictures');
// Never address an existing server or emulator.
for (const port of [5077,5680,5681]) {
  const check=createServer();
  check.listen(port,'127.0.0.1');
  await once(check,'listening');
  check.close();
  await once(check,'close');
}
const root=mkdtempSync(join(tmpdir(),'bk-android-'));
const home=join(root,'home'), prefs=join(home,'.android'), avd=join(prefs,'avd');
mkdirSync(avd,{recursive:true});
const env={...process.env, HOME:home, ANDROID_AVD_HOME:avd, ANDROID_USER_HOME:prefs, ANDROID_ADB_SERVER_PORT:'5077'};
const command=(binary,args,options={})=>execFileSync(join(sdk,binary),args,{env,maxBuffer:10e6,timeout:30000,...options});
const binary=(...args)=>command('platform-tools/adb',['-P','5077','-s','emulator-5680',...args]);
const adb=(...args)=>String(binary(...args)).trim();
const run=cmd=>adb('shell',cmd);

let emulator, tag;
try {
  command('cmdline-tools/latest/bin/avdmanager',['create','avd','-k','system-images;android-36;google_apis;arm64-v8a',
    '-n','BKGuide','-d','pixel_6'],{input:'no\n'});
  command('platform-tools/adb',['-P','5077','--one-device','emulator-5680','start-server']);
  emulator=spawn(join(sdk,'emulator/emulator'),['-avd','BKGuide','-port','5680','-no-window','-no-snapshot',
    '-no-audio','-no-metrics','-no-boot-anim','-no-sim','-camera-back','none','-camera-front','none',
    '-cores','2','-memory','2048','-gpu','swiftshader','-network-user-mode-options','restrict=on,ipv6=off',
    '-wifi-user-mode-options','restrict=on,ipv6=off','-dns-server','127.0.0.1'],{env,stdio:'ignore'});
  process.on('exit',()=>{if (emulator.exitCode===null) emulator.kill();});
  for (let n=0;n<90;n++) {
    await wait(1500);
    assert.equal(emulator.exitCode,null,'Emulator failed to start');
    try { if (run('getprop sys.boot_completed')==='1') break; } catch {}
  }
  assert.equal(adb('emu','avd','name').split(/\r?\n/)[0],'BKGuide');
  assert.equal(run('getprop ro.kernel.qemu'),'1');
  assert.equal(run('getprop ro.build.version.sdk'),'36');
  assert.equal(run('getprop sys.boot_completed'),'1');
  assert.match(run('wm size'),/1080x2400/);
  assert.equal(run('pm path com.okgodoit.billionairekart || true'),'');
  run('cmd connectivity airplane-mode enable;svc wifi disable;settings put system screen_off_timeout 3600000;'+
    'settings put global window_animation_scale 0;settings put global transition_animation_scale 0;'+
    'settings put global animator_duration_scale 0;input keyevent KEYCODE_WAKEUP;wm dismiss-keyguard');
  assert.equal(run('cmd connectivity airplane-mode'),'enabled');
  adb('push',apk,'/sdcard/Download/');
  assert.equal(run('sha256sum /sdcard/Download/'+release.name).split(' ')[0],release.sha256);
  run('am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/'+release.name);
  for(tag of tags) {
    language();
    installation();
    cpSync(join(root,tag),join(output,tag),{recursive:true});
  }
} finally {
  if (emulator?.exitCode===null) {
    emulator.kill();
    await once(emulator,'exit');
  }
  if (emulator) command('platform-tools/adb',['-P','5077','kill-server']);
  rmSync(root,{recursive:true,force:true});
}

function dump(step) {
  const xml=adb('exec-out','uiautomator','dump','/dev/tty');
  writeFileSync(join(root,tag+'-'+step+'.xml'),xml);
  return [...xml.matchAll(/<node ([^>]+)/g)].map(([,line])=>{
    const entry=Object.fromEntries([...line.matchAll(/([a-z-]+)=(["'])(.*?)\2/gs)].map(a=>[a[1],a[3]]));
    const [x,y,r,b]=entry.bounds.match(/\d+/g).map(Number);
    return {...entry,x,y,r,b,cx:(x+r)>>1,cy:(y+b)>>1,id:entry['resource-id'].split('/').pop()};
  });
}
function pick(page,id) {
  const node=page.find(n=>n.id===id);
  assert.ok(node,'missing '+id+' on '+page.map(n=>n.id+' '+n.text).join(' / '));
  return node;
}
function language() {
  const loc=languages[tag];
  // Settings starts the preference list with its app language. Move two
  // secondary choices to save the list through the real on-screen settings.
  run('am force-stop com.android.settings;cmd locale set-app-locales com.android.settings --locales '+
    loc+',en-US,es-US,vi-VN;am start -W -a android.settings.LOCALE_SETTINGS;sleep .45');
  const list=dump('language').filter(n=>n.id==='miniLabel');
  assert.ok(list.length>=3);
  const x=tag==='ar'?96:984;
  for(const [a,b] of [[2,1],[1,2],[2,1]]){
    run('input swipe '+x+' '+list[a].cy+' '+x+' '+list[b].cy+' 720; sleep .8');
    if(run('getprop persist.sys.locale')===loc)break;
  }
  run('cmd locale set-app-locales com.android.settings;sleep .4');
  const current=run('getprop persist.sys.locale');
  assert.ok(current===loc||tag==='id'&&current==='in-ID',tag+' got '+current);
  run('am force-stop com.android.settings;am force-stop com.google.android.documentsui;'+
    'am start -W -a android.intent.action.VIEW_DOWNLOADS;sleep .45');
}
function installation() {
  const dir=join(root,tag);
  mkdirSync(dir,{recursive:true});
  const rects={};
  function capture(name,rect){
    const image=binary('exec-out','screencap','-p');
    assert.equal(image.readUInt32BE(16),1080); assert.equal(image.readUInt32BE(20),2400);
    assert.ok(image.length>45000);
    writeFileSync(join(dir,name+'.png'),image);
    rects[name]=rect;
  }
  let files=dump('files');
  if(files.some(n=>n.id==='sub_menu_list')){
    const list=pick(files,'sub_menu_list');
    run('input tap '+list.cx+' '+list.cy+';sleep .45');
    files=dump('files');
  }
  assert.equal(pick(files,'title').text,release.name);
  const f=pick(files,'item_root');
  assert.equal(f.r-f.x,1080);
  capture('files',[f.y-147,f.b+46,33,f.y,1014,f.b-f.y]);
  run('input tap '+f.cx+' '+f.cy+';sleep .45');
  function dialog(step,content,press){
    const page=dump(step);
    const title=pick(page,'alertTitle'),panel=pick(page,'parentPanel'),action=pick(page,'button1');
    assert.ok(title.package==='com.google.android.packageinstaller'&&action.enabled==='true');
    if(step!=='prompt')assert.equal(title.text,'Billionaire Kart');
    const body=pick(page,content);
    assert.ok(body.text);
    console.log(tag,step,action.text,body.text);
    capture(step,[panel.y-36,panel.b+36,action.x+6,action.y+16,action.r-action.x-12,action.b-action.y-32]);
    const click=pick(page,press);
    run('input tap '+click.cx+' '+click.cy+'; sleep '+(step==='install'?'1.2':'.5'));
  }
  dialog('prompt','message','button1');
  const settings=dump('settings'),toggle=settings.find(n=>n.checkable==='true');
  assert.ok(toggle?.package==='com.android.settings'&&toggle.checked==='false'&&toggle.enabled==='true');
  const label=settings.find(n=>n.text&&n.cy>=toggle.y&&n.cy<=toggle.b);
  assert.ok(label);
  console.log(tag,'settings',label.text);
  capture('settings',[toggle.y-259,toggle.b+42,tag==='ar'?18:873,toggle.cy-67,189,134]);
  run('input tap '+toggle.cx+' '+toggle.cy+'; sleep 1.4');
  if(!run('dumpsys activity activities | grep topResumedActivity').includes('com.google.android.packageinstaller')){
    run('am start -W -a android.intent.action.VIEW_DOWNLOADS; sleep .55; input tap '+f.cx+' '+f.cy+'; sleep .45');
  }
  dialog('install','install_confirm_question','button1');
  dialog('installed','install_success','button2');
  assert.equal(run('pm uninstall com.okgodoit.billionairekart'),'Success');
  run('cmd appops set com.android.providers.downloads REQUEST_INSTALL_PACKAGES default');
  // Measure the separate route through the Settings menu as well. Android
  // positions and wraps each row differently depending on the translation.
  const marked=(name,point,box)=>{
    assert.ok(point?.package==='com.android.settings'&&point.text,name+' '+point?.text);
    console.log(tag,name,point.text);
    const [x,y,r,b]=box||[Math.max(12,point.x-28),point.y-24,Math.min(1068,point.r+28),point.b+24];
    capture(name,[y-58,b+58,x,y,r-x,b-y]);
    run('input tap '+point.cx+' '+point.cy+'; sleep .55');
  };
  const titles=nodes=>nodes.filter(n=>n.id==='title');
  function bottom(name){
    run('input swipe 572 2075 572 612 220; sleep .8');
    return dump(name);
  }
  run('am force-stop com.android.settings;am start -W -a android.settings.SETTINGS;sleep .65');
  const first=dump('menuApps'),search=pick(first,'search_action_bar'),apps=titles(first)[3];
  const appRow=first.find(n=>n.clickable==='true'&&n.y<=apps.cy&&n.b>=apps.cy);
  rects.menuSearch=[search.y-15,search.b+36,search.x,search.y,search.r-search.x,search.b-search.y];
  marked('menuApps',apps,[23,appRow.y+12,1057,appRow.b-12]);
  // These positions follow the Settings list on the API 36 Google APIs
  // image. Verify the heading after each action, including both routes to
  // the install permission. Stop if Android has moved an item.
  const second=bottom('menuSpecial');
  assert.equal(pick(second,'collapsing_toolbar')['content-desc'],apps.text);
  const special=titles(second).at(-3);
  marked('menuSpecial',special);
  const third=bottom('menuInstall');
  assert.equal(pick(third,'collapsing_toolbar')['content-desc'],special.text);
  const unknown=titles(third).at(-8);
  marked('menuInstall',unknown);
  const fourth=dump('menuSource');
  assert.ok(fourth.some(n=>n.text===unknown.text));
  const browser=fourth.find(n=>n.text==='Chrome');
  assert.ok(browser);
  const row=fourth.find(n=>n.clickable==='true'&&n.y<=browser.cy&&n.b>=browser.cy);
  marked('menuSource',browser,[25,row.y+13,1055,row.b-13]);
  const last=dump('menuSettings'),control=last.find(n=>n.checkable==='true');
  assert.ok(last.some(n=>n.text==='Chrome')&&control?.package==='com.android.settings'&&control.checked==='false');
  capture('menuSettings',[control.y-34,control.b+42,tag==='ar'?18:873,control.cy-67,189,134]);
  writeFileSync(join(dir,'layout.json'),JSON.stringify(rects)+'\n');
}
