import { catalog } from './models.js';
import { shots, examples } from './screens.js';
import { browserLanguages, languageOrder, readChoice } from '../../src/i18n/index.js';

export function setupGuide(by, guide, primary, reached) {
 const box=by('installer'), device=by('device'), os=by('osVersion'), variant=by('variant');
 // Worldwide Android usage, with secondary estimates for smaller brands.
 const names={
   samsung:'Samsung Galaxy',mi:'Xiaomi / Redmi / POCO',vivo:'vivo / iQOO',oppo:'OPPO',
   honor:'HONOR',realme:'realme',infinix:'Infinix',tecno:'TECNO',fire:'Amazon Fire tablet',
   moto:'Motorola',huawei:'Huawei (EMUI)',itel:'itel',pixel:'Google Pixel',one:'OnePlus',
   zte:'ZTE',sony:'Sony Xperia',nothing:'Nothing / CMF',nokia:'Nokia / HMD',asus:'ASUS / Zenfone',
   any:'Other / not sure'
 };
 const recognizable=[
   ['samsung',/^(?:sm-[a-z]\d|samsung\b|galaxy (?:tab |[aszmfj]\d|z ))/],
   ['pixel',/^(?:google )?pixel(?:\s|$)/],['moto',/^(?:moto\b|motorola\b|xt\d{4})/],
   ['mi',/^(?:xiaomi\b|redmi\b|poco\b|mi \d)/],['one',/^oneplus\b/],['oppo',/^oppo\b/],
   ['realme',/^realme\b/],['vivo',/^(?:vivo|iqoo)\b/],['sony',/^(?:sony\b|xperia\b|xq-)/],
   ['huawei',/^huawei\b/],['honor',/^honor\b/],['infinix',/^infinix\b/],
   ['nokia',/^(?:nokia|hmd)\b/],['asus',/^(?:asus|zenfone|rog phone)/],
   ['nothing',/^(?:nothing|cmf)\b/],['tecno',/^tecno\b/],['itel',/^itel\b/],['zte',/^zte\b/],
   ['fire',/^kf(?:rap|ras|tu|sn|ra|tr|trp|on|ma|ka|qu|mu)wi$/]
 ];
 function family(value){
   if(typeof value!=='string')return '';
   const model=value.trim().toLowerCase().replace(/\s+/g,' ');
   if(!model||model==='k'||catalog.ambiguous.includes(model))return '';
   if(/^(?:pixel (?:watch|buds)|sm-r\d|samsung (?:tv|watch)|galaxy watch|pixelbook)/.test(model))return '';
   return Object.keys(catalog).find(key=>catalog[key].includes(model)) ||
     recognizable.find(([,pattern])=>pattern.test(model))?.[0] || '';
 }
 // Samsung My Files changes between versions. Link to the matching illustrated manual.
 const galaxyFiles={
   9:['S10','ecms/dam/att/devicesupport/ATT-G970U-G973U-G975U-EN-UM-TN-SAT-022119-FINAL.pdf#page=98'],
   10:['S20','ecms/dam/att/devicesupport/ATT-G981U-G986U-G988U-EN-UM-TN-TAW-021320-FINAL-WEB.pdf#page=98'],
   11:['S21','idpassets/images/support/device-support/SAM-G991U-G996U-G998U-EN-UM-TN-TLF-011421.pdf#page=104'],
   12:['S22','idpassets/images/support/device-support/SAM-S901-S906-S908-EN-UM-OS12-021022-FINAL.pdf#page=101'],
   13:['S23','idpassets/images/support/device-support/SAM-S911-S916-S918-EN-UM-OS13-020623-FINAL.pdf#page=98'],
   14:['S24','scmsassets/support/wireless/sam-s921-s926-s928-en-ug-os14-011824-final.pdf#page=93'],
   15:['S25','scmsassets/support/wireless/sam-s931-s936-s937-s938-en-ug-os15-051325-final.pdf#page=78'],
   16:['S26','scmsassets/support/wireless/sam-s942-s947-s948-en-ug-os16-022726-final.pdf#page=78']
 };
 const shotNames={webview:'Update needed on first launch with an older WebView',consent:'Continue on Android’s one-time installation prompt',files:'The downloaded game in Downloads',prompt:'Settings in the permission prompt',
    settings:'The switch for the app that opened the file',install:'Install Billionaire Kart',installed:'Open Billionaire Kart'};
 let chosenPrompt='',restoreBlocker=false;
 // A frame belongs to one exact screenshot. Use localized Android 16
 // examples only where the guide already offers this version of Android.
 const tag=languageOrder(readChoice(),[],browserLanguages())[0];
 const folder='steps/16/'+tag+'/';
 let frames={};
 // Pick each step independently. A Files prompt and a browser prompt can be
 // different on the very same OS. Only use a brand image for its documented UI.
 const release=v=>v==='12L'?12.1:Number(v);
 function matchingExamples(version,mode){
   const language=(navigator.language||'en').toLowerCase();
   const matches=l=>language===l.toLowerCase()||language.startsWith(l.toLowerCase()+'-')||
     (l==='zh-TW'&&/^zh-(?:hant|hk|mo)\b/i.test(language));
   const photos={};
   const {kind,path}=by('menuText').dataset;
   for(const example of examples){
     let x=example;
     // A Settings screenshot can show both Search and a menu row. Reuse
     // the original and frame only the control for the selected route.
     if(kind==='search'&&x.searchRect)x={...x,role:'menuSearch',rect:x.searchRect,crop:x.searchCrop,paths:null,kinds:null};
     if(x.manual&&mode!=='manual'||x.kinds&&!x.kinds.includes(kind)||x.paths&&!x.paths.includes(path))continue;
     if((x.brand!=='all'&&x.brand!==key&&!x.also?.includes(key))||x.variants&&!x.variants.includes(Number(variant.value))||x.variant!=null&&String(x.variant)!==variant.value)continue;
     if(x.language&&!matches(x.language)||x.excludeLanguage&&matches(x.excludeLanguage))continue;
     if(!version&&!x.default)continue;
     if(version&&(x.unknownOnly||x.versions&&!x.versions.includes(version)||x.os&&x.os!==version||
        x.min&&release(version)<x.min||x.max&&release(version)>x.max))continue;
     const rank=(x.language?16:0)+(x.brand===key?8:0)+(x.os?4:0)+(x.versions?2:0)+(x.manual?1:0);
     if(!photos[x.role]||photos[x.role].rank<rank)photos[x.role]={rank,pic:x};
   }
   return Object.fromEntries(Object.entries(photos).map(([role,x])=>[role,x.pic]));
 }
 function nearest(version,role){
   if(shots[version]?.[role])return version;
   const target=release(version)||16;
   return Object.keys(shots).filter(v=>shots[v][role]).sort((a,b)=>
     Math.abs(release(a)-target)-Math.abs(release(b)-target)||release(a)-release(b))[0];
 }
 function showPictures(version){
   const oneTime=shots[version]?.consent&&!shots[version].consent.extra;
   by('updateHelp').hidden=!shots[version]?.webview;
   const choice=by('promptChoice'),blocker=key==='samsung'&&(!major||major>=14);
   if(blocker&&!choice.querySelector('[value="blocked"]'))choice.add(new Option('Samsung Auto Blocker','blocked'),2);
   if(!blocker)choice.querySelector('[value="blocked"]')?.remove();
   choice.value=chosenPrompt||(oneTime&&key==='any'?'consent':'settings');
   const mode=choice.value,stopped=['harmful','identity','managed'].includes(mode);
   const petal=mode==='manual'&&by('menuText').dataset.path.includes('Petal Search');
   by('allowText').textContent=petal?'Tap “Allow”. If you see a switch instead, turn it on.':
     ['realme','oppo','honor','huawei','fire','samsung','one','mi'].includes(key)?
       'Turn on installation for that app.':'Turn on “Allow from this source”.';
   const slot=by(mode==='manual'?'manualSwitch':'quickSwitch');
   if(by('switchStep').parentNode!==slot)slot.append(by('switchStep'));
   const photos=matchingExamples(version,mode);
   by('whichPrompt').hidden=false;
   by('sourceStep').hidden=mode!=='settings'&&mode!=='manual';
   by('findSwitch').hidden=mode!=='settings';
   const miFiles=key==='mi'&&(!major||major>=14);
   by('fileRoute').hidden=miFiles||key==='fire';
   by('fireFiles').hidden=key!=='fire';
   by('miFiles').hidden=!miFiles;
   const galaxyHelp=by('myFiles');
   galaxyHelp.hidden=key!=='samsung'||!!photos.files;
   if(!galaxyHelp.hidden){
     const layout=galaxyHelp.querySelector('.fileLayout');
     layout.classList.toggle('row',!major||major>=16);
     layout.classList.toggle('left',major===11);
     const example=by('fileExample');
     const source=galaxyFiles[major];
     example.href=source?'https://www.att.com/'+source[1]:'https://www.samsung.com/uk/support/mobile-devices/how-to-find-and-manage-files-on-your-samsung-galaxy-device/';
     example.textContent=source?'See My Files on the Galaxy '+source[0]+' (PDF)':'See Samsung’s My Files guide';
   }
   // A list switch and a radio choice look different from the stock Android screen.
   const grant=by('grant');
   const rowSwitch=['samsung','oppo','realme','one'].includes(key)&&(!major||major>=11);
   grant.hidden=!!photos.settings||!(petal||rowSwitch);
   grant.classList.toggle('radio',!!petal);
   grant.firstElementChild.textContent=petal?'Allow':'Chrome';
   for(const part of box.querySelectorAll('[data-mode]'))part.hidden=part.dataset.mode!==mode;
   by('fallback').hidden=!stopped;
   by('autoHint').hidden=!blocker;
   by('putBack').hidden=!blocker||!restoreBlocker;
   by('nextStep').hidden=stopped&&!choice.closest('section').hidden;
   by('skipLine').hidden=stopped;
   by('scanLink').hidden=key==='fire';
   const splitSource=!!photos.prompt!==!!photos.settings;
   let lastCaption='';
   for(const fig of box.querySelectorAll('figure[data-shot]')){
     const role=fig.dataset.shot;
     if(fig.closest('[data-mode],#updateHelp,#sourceStep')?.hidden){
       fig.hidden=true;
       continue;
     }
     const photo=photos[role]||(role==='autoSecurity'?photos.menuGalaxySecurity:null);
     if(role==='files'&&(!galaxyHelp.hidden||miFiles&&!photo)){fig.hidden=true;continue}
     if(role==='settings'&&!grant.hidden){fig.hidden=true;continue}
     if(!photo&&role.startsWith('menu')){fig.hidden=true;continue}
     const actual=photo?photo.os:nearest(version,role);
     let pic=photo||shots[actual]?.[role];
     fig.hidden=!pic;
     if(!pic)continue;
     const local=photo&&role==='settings'?'menuSettings':role;
     const frame=(photo?photo.file.startsWith('steps/android16-'):actual==='16')&&frames[local];
     if(frame)pic={file:folder+(role==='menuSearch'?'menuApps':local)+'.png',rect:frame,w:1080,h:2400};
     const state=pic.file+'|'+splitSource+'|'+version+'|'+key+'|'+mode;
     if(fig.dataset.state===state){
       if(fig.closest('#menuText'))lastCaption=fig.dataset.caption||'';
       continue;
     }
     Object.assign(fig.dataset,{state,file:pic.file,source:photo?.source||'emulator',
       os:actual||'',brand:photo?.brand||'',quality:photo?(photo.evidence||'manufacturer example'):
       !version?'example':version===actual?'same release':'nearby release'});
     // A phone-specific example can name a different app from the emulator.
     // Frame only the stock action in that case, keeping the original a tap away.
     const [start,bottom,x,y,width,height]=pic.rect;
     const actionOnly=frame?{prompt:y-50,settings:y-32}:({
       '16':{prompt:1140,settings:947},'15':{prompt:1102,settings:947},'14':{prompt:1107,settings:947}
     })[actual];
     const trim=!photo&&(pic.trim||(splitSource||key!=='any'&&key!=='pixel')&&actionOnly?.[role]);
     // Older full-screen installers put the question and buttons far apart.
     // Show two parts of the same original in order, leaving out only the blank middle.
     const heading=!photo&&['8.0','8.1','9'].includes(actual)&&pic.h===1920?({install:[63,419],installed:[775,1140]})[role]:null;
     const prefix=heading?heading[1]-heading[0]:0;
     const top=trim||start,size=bottom-top+prefix;
     const [left,right]=pic.crop||[0,pic.w],wide=right-left;
     const a=document.createElement('a'),im=new Image();
     a.href=pic.file;a.target='_blank';a.rel='noopener';
     a.style.aspectRatio=wide+'/'+size;
     im.width=pic.w;im.height=pic.h;im.alt=photo?.caption||shotNames[role];im.loading='lazy';
     im.style.cssText='width:'+100*pic.w/wide+'%;left:'+(-100*left/wide)+'%;top:'+(100*(prefix-top)/size)+'%';
     if(frame)im.addEventListener('error',()=>{
       delete frames[local];
       if(im.isConnected)showPictures(os.value);
     },{once:true});
     im.src=pic.file;
     a.setAttribute('aria-label',im.alt+'. Open full screenshot');a.append(im);
     if(heading){
       const upper=im.cloneNode(false);upper.alt='';
       upper.style.top=-100*heading[0]/size+'%';
       upper.style.clipPath='inset(0 0 '+100*(pic.h-heading[1])/pic.h+'% 0)';
       a.append(upper);
     }
     if(!photo&&actual==='12L'&&role==='settings'){
       // The tablet puts 1,950 pixels of blank space between label and control.
       const label=im.cloneNode(false);label.alt='';label.style.left='0';
       label.style.clipPath='inset(0 '+100*(pic.w-522)/pic.w+'% 0 0)';
       a.append(label);
     }
     if(width){
       const mark=document.createElement('i');mark.setAttribute('aria-hidden','true');
       mark.style.cssText='left:'+100*(x-left)/wide+'%;top:'+100*(y-top+prefix)/size+'%;width:'+100*width/wide+'%;height:'+100*height/size+'%';
       a.append(mark);
     }
     fig.replaceChildren(a);
     if(photo||!version||actual==='12L'||version!==actual||role!=='installed'&&(role!=='settings'||splitSource)){
       const caption=document.createElement('figcaption');
       const hint=role==='prompt'?(pic.extra?'':' · Your app name may differ.'):actual==='12L'&&role!=='files'?' · Tap to enlarge.':'';
       caption.textContent=photo?.also?.includes(key)?photo.caption+' example':photo?.caption||'Android '+actual+' example'+(version&&version!==actual?' · Your screen may look different.':trim?'':hint);
       if(fig.closest('#menuText')){
         const value=caption.textContent.replace(/ · (Chrome is an example|Match your app’s name)\.$/,'').replace(/\.$/,'');
         fig.dataset.caption=value;
         if(value===lastCaption)continue;
         lastCaption=value;
       }
       fig.append(caption);
     }
   }
 }
 let key='any',major=0,paths=[],miAndroidOne=false;
 function renderPath(){
   const {path,kind,items,link}=permissionSteps(key,major,paths[Number(variant.value)]);
   Object.assign(by('menuText').dataset,{path,kind});
   const list=by('menuText');
   by('quickSwitch').append(by('switchStep'));
   list.replaceChildren();
   // Labels and instructions come exclusively from the fixed menus above.
   function step(text,role){
     const li=document.createElement('li'),body=document.createElement('div');
     body.innerHTML=text;
     li.append(body);list.append(li);
     if(role){
       const f=document.createElement('figure');
       f.dataset.shot='menu'+role;f.hidden=true;body.append(f);
     }
     return body;
   }
   for(const [text,role] of items)step(text,role);
   step('').id='manualSwitch';
   by('manufacturer').replaceChildren();
   if(link){
     const a=document.createElement('a');a.href=link[0];a.target='_blank';a.rel='noopener';a.textContent=link[1];
     by('manufacturer').append(a);
   }
 }
 function applyDevice(){
   key=device.value||'any';major=parseInt(os.value,10)||0;
   by('filesApp').textContent=key==='samsung'?'My Files':['mi','asus','infinix'].includes(key)?'File Manager':key==='any'?'Files or My Files':'Files';
   by('buildPath').textContent=key==='samsung'?'Open Settings, tap About phone, then tap Software information.':
     key==='pixel'?'Open Settings and tap About phone.':'Search Settings for “Build number”.';
   by('findVersion').hidden=!!os.value||key==='fire'||!isAndroid;
   by('versionSteps').textContent=key==='samsung'?'Open Settings, tap About phone, then tap Software information. Look for Android version.':
     'Open Settings and search for “Android version”.';
   paths=options(key,major);
   variant.replaceChildren();
   paths.forEach(([path,,label],i)=>variant.add(new Option(label||path.split(' → ')[0],i)));
   by('variantPick').hidden=paths.length<2;
   if(major&&major<12&&paths[1]?.[0]===legacy)variant.value='1';
   if((major===12||major===13)&&['one','realme','oppo'].includes(key))variant.value='1';
   if(major&&major<12&&['one','oppo','realme'].includes(key))variant.value='2';
   if(major&&major<10&&['huawei','honor','vivo'].includes(key))variant.value='1';
   if(major&&key==='mi')variant.value=major>=15?'0':major<10?'2':'1';
   if(key==='mi'&&miAndroidOne&&(!major||major<12))variant.value='3';


   const unsupported=major>0&&major<8;
   by('compatibility').hidden=!unsupported;
   box.classList.toggle('unsupported',unsupported);
   by('compatibility').textContent=unsupported?'You’ll need Android 8 or later to install. You can still play in your browser.':'';
   by('apkFile').hidden=unsupported;
   renderPath();showPictures(os.value);
 }
 // This code runs on the device. Location changes option order only.
 const zoneCountry={"Africa/Abidjan":"CI","Africa/Accra":"GH","Africa/Addis_Ababa":"ET","Africa/Algiers":"DZ","Africa/Asmara":"ER","Africa/Asmera":"ER","Africa/Bamako":"ML","Africa/Bangui":"CF","Africa/Banjul":"GM","Africa/Bissau":"GW","Africa/Blantyre":"MW","Africa/Brazzaville":"CG","Africa/Bujumbura":"BI","Africa/Cairo":"EG","Africa/Casablanca":"MA","Africa/Ceuta":"ES","Africa/Conakry":"GN","Africa/Dakar":"SN","Africa/Dar_es_Salaam":"TZ","Africa/Djibouti":"DJ","Africa/Douala":"CM","Africa/El_Aaiun":"EH","Africa/Freetown":"SL","Africa/Gaborone":"BW","Africa/Harare":"ZW","Africa/Johannesburg":"ZA","Africa/Juba":"SS","Africa/Kampala":"UG","Africa/Khartoum":"SD","Africa/Kigali":"RW","Africa/Kinshasa":"CD","Africa/Lagos":"NG","Africa/Libreville":"GA","Africa/Lome":"TG","Africa/Luanda":"AO","Africa/Lubumbashi":"CD","Africa/Lusaka":"ZM","Africa/Malabo":"GQ","Africa/Maputo":"MZ","Africa/Maseru":"LS","Africa/Mbabane":"SZ","Africa/Mogadishu":"SO","Africa/Monrovia":"LR","Africa/Nairobi":"KE","Africa/Ndjamena":"TD","Africa/Niamey":"NE","Africa/Nouakchott":"MR","Africa/Ouagadougou":"BF","Africa/Porto-Novo":"BJ","Africa/Sao_Tome":"ST","Africa/Tripoli":"LY","Africa/Tunis":"TN","Africa/Windhoek":"NA","America/Adak":"US","America/Anchorage":"US","America/Anguilla":"AI","America/Antigua":"AG","America/Araguaina":"BR","America/Argentina/Buenos_Aires":"AR","America/Argentina/Catamarca":"AR","America/Argentina/Cordoba":"AR","America/Argentina/Jujuy":"AR","America/Argentina/La_Rioja":"AR","America/Argentina/Mendoza":"AR","America/Argentina/Rio_Gallegos":"AR","America/Argentina/Salta":"AR","America/Argentina/San_Juan":"AR","America/Argentina/San_Luis":"AR","America/Argentina/Tucuman":"AR","America/Argentina/Ushuaia":"AR","America/Aruba":"AW","America/Asuncion":"PY","America/Atikokan":"CA","America/Atka":"US","America/Bahia":"BR","America/Bahia_Banderas":"MX","America/Barbados":"BB","America/Belem":"BR","America/Belize":"BZ","America/Blanc-Sablon":"CA","America/Boa_Vista":"BR","America/Bogota":"CO","America/Boise":"US","America/Buenos_Aires":"AR","America/Cambridge_Bay":"CA","America/Campo_Grande":"BR","America/Cancun":"MX","America/Caracas":"VE","America/Catamarca":"AR","America/Cayenne":"GF","America/Cayman":"KY","America/Chicago":"US","America/Chihuahua":"MX","America/Ciudad_Juarez":"MX","America/Coral_Harbour":"CA","America/Cordoba":"AR","America/Costa_Rica":"CR","America/Coyhaique":"CL","America/Creston":"CA","America/Cuiaba":"BR","America/Curacao":"CW","America/Danmarkshavn":"GL","America/Dawson":"CA","America/Dawson_Creek":"CA","America/Denver":"US","America/Detroit":"US","America/Dominica":"DM","America/Edmonton":"CA","America/Eirunepe":"BR","America/El_Salvador":"SV","America/Ensenada":"MX","America/Fort_Nelson":"CA","America/Fort_Wayne":"US","America/Fortaleza":"BR","America/Glace_Bay":"CA","America/Godthab":"GL","America/Goose_Bay":"CA","America/Grand_Turk":"TC","America/Grenada":"GD","America/Guadeloupe":"GP","America/Guatemala":"GT","America/Guayaquil":"EC","America/Guyana":"GY","America/Halifax":"CA","America/Havana":"CU","America/Hermosillo":"MX","America/Indiana/Indianapolis":"US","America/Indiana/Knox":"US","America/Indiana/Marengo":"US","America/Indiana/Petersburg":"US","America/Indiana/Tell_City":"US","America/Indiana/Vevay":"US","America/Indiana/Vincennes":"US","America/Indiana/Winamac":"US","America/Indianapolis":"US","America/Inuvik":"CA","America/Iqaluit":"CA","America/Jamaica":"JM","America/Jujuy":"AR","America/Juneau":"US","America/Kentucky/Louisville":"US","America/Kentucky/Monticello":"US","America/Knox_IN":"US","America/Kralendijk":"BQ","America/La_Paz":"BO","America/Lima":"PE","America/Los_Angeles":"US","America/Louisville":"US","America/Lower_Princes":"SX","America/Maceio":"BR","America/Managua":"NI","America/Manaus":"BR","America/Marigot":"MF","America/Martinique":"MQ","America/Matamoros":"MX","America/Mazatlan":"MX","America/Mendoza":"AR","America/Menominee":"US","America/Merida":"MX","America/Metlakatla":"US","America/Mexico_City":"MX","America/Miquelon":"PM","America/Moncton":"CA","America/Monterrey":"MX","America/Montevideo":"UY","America/Montreal":"CA","America/Montserrat":"MS","America/Nassau":"BS","America/New_York":"US","America/Nipigon":"CA","America/Nome":"US","America/Noronha":"BR","America/North_Dakota/Beulah":"US","America/North_Dakota/Center":"US","America/North_Dakota/New_Salem":"US","America/Nuuk":"GL","America/Ojinaga":"MX","America/Panama":"PA","America/Pangnirtung":"CA","America/Paramaribo":"SR","America/Phoenix":"US","America/Port-au-Prince":"HT","America/Port_of_Spain":"TT","America/Porto_Velho":"BR","America/Puerto_Rico":"PR","America/Punta_Arenas":"CL","America/Rainy_River":"CA","America/Rankin_Inlet":"CA","America/Recife":"BR","America/Regina":"CA","America/Resolute":"CA","America/Rio_Branco":"BR","America/Rosario":"AR","America/Santa_Isabel":"MX","America/Santarem":"BR","America/Santiago":"CL","America/Santo_Domingo":"DO","America/Sao_Paulo":"BR","America/Scoresbysund":"GL","America/Shiprock":"US","America/Sitka":"US","America/St_Barthelemy":"BL","America/St_Johns":"CA","America/St_Kitts":"KN","America/St_Lucia":"LC","America/St_Thomas":"VI","America/St_Vincent":"VC","America/Swift_Current":"CA","America/Tegucigalpa":"HN","America/Thule":"GL","America/Thunder_Bay":"CA","America/Tijuana":"MX","America/Toronto":"CA","America/Tortola":"VG","America/Vancouver":"CA","America/Whitehorse":"CA","America/Winnipeg":"CA","America/Yakutat":"US","America/Yellowknife":"CA","Antarctica/Casey":"AQ","Antarctica/Davis":"AQ","Antarctica/DumontDUrville":"AQ","Antarctica/Macquarie":"AU","Antarctica/Mawson":"AQ","Antarctica/McMurdo":"AQ","Antarctica/Palmer":"AQ","Antarctica/Rothera":"AQ","Antarctica/Syowa":"AQ","Antarctica/Troll":"AQ","Antarctica/Vostok":"AQ","Arctic/Longyearbyen":"SJ","Asia/Aden":"YE","Asia/Almaty":"KZ","Asia/Amman":"JO","Asia/Anadyr":"RU","Asia/Aqtau":"KZ","Asia/Aqtobe":"KZ","Asia/Ashgabat":"TM","Asia/Ashkhabad":"TM","Asia/Atyrau":"KZ","Asia/Baghdad":"IQ","Asia/Bahrain":"BH","Asia/Baku":"AZ","Asia/Bangkok":"TH","Asia/Barnaul":"RU","Asia/Beirut":"LB","Asia/Bishkek":"KG","Asia/Brunei":"BN","Asia/Calcutta":"IN","Asia/Chita":"RU","Asia/Chongqing":"CN","Asia/Chungking":"CN","Asia/Colombo":"LK","Asia/Dacca":"BD","Asia/Damascus":"SY","Asia/Dhaka":"BD","Asia/Dili":"TL","Asia/Dubai":"AE","Asia/Dushanbe":"TJ","Asia/Famagusta":"CY","Asia/Gaza":"PS","Asia/Harbin":"CN","Asia/Hebron":"PS","Asia/Ho_Chi_Minh":"VN","Asia/Hong_Kong":"HK","Asia/Hovd":"MN","Asia/Irkutsk":"RU","Asia/Istanbul":"TR","Asia/Jakarta":"ID","Asia/Jayapura":"ID","Asia/Jerusalem":"IL","Asia/Kabul":"AF","Asia/Kamchatka":"RU","Asia/Karachi":"PK","Asia/Kashgar":"CN","Asia/Kathmandu":"NP","Asia/Katmandu":"NP","Asia/Khandyga":"RU","Asia/Kolkata":"IN","Asia/Krasnoyarsk":"RU","Asia/Kuala_Lumpur":"MY","Asia/Kuching":"MY","Asia/Kuwait":"KW","Asia/Macao":"MO","Asia/Macau":"MO","Asia/Magadan":"RU","Asia/Makassar":"ID","Asia/Manila":"PH","Asia/Muscat":"OM","Asia/Nicosia":"CY","Asia/Novokuznetsk":"RU","Asia/Novosibirsk":"RU","Asia/Omsk":"RU","Asia/Oral":"KZ","Asia/Phnom_Penh":"KH","Asia/Pontianak":"ID","Asia/Pyongyang":"KP","Asia/Qatar":"QA","Asia/Qostanay":"KZ","Asia/Qyzylorda":"KZ","Asia/Rangoon":"MM","Asia/Riyadh":"SA","Asia/Saigon":"VN","Asia/Sakhalin":"RU","Asia/Samarkand":"UZ","Asia/Seoul":"KR","Asia/Shanghai":"CN","Asia/Singapore":"SG","Asia/Srednekolymsk":"RU","Asia/Taipei":"TW","Asia/Tashkent":"UZ","Asia/Tbilisi":"GE","Asia/Tehran":"IR","Asia/Tel_Aviv":"IL","Asia/Thimbu":"BT","Asia/Thimphu":"BT","Asia/Tokyo":"JP","Asia/Tomsk":"RU","Asia/Ujung_Pandang":"ID","Asia/Ulaanbaatar":"MN","Asia/Ulan_Bator":"MN","Asia/Urumqi":"CN","Asia/Ust-Nera":"RU","Asia/Vientiane":"LA","Asia/Vladivostok":"RU","Asia/Yakutsk":"RU","Asia/Yangon":"MM","Asia/Yekaterinburg":"RU","Asia/Yerevan":"AM","Atlantic/Azores":"PT","Atlantic/Bermuda":"BM","Atlantic/Canary":"ES","Atlantic/Cape_Verde":"CV","Atlantic/Faeroe":"FO","Atlantic/Faroe":"FO","Atlantic/Jan_Mayen":"NO","Atlantic/Madeira":"PT","Atlantic/Reykjavik":"IS","Atlantic/South_Georgia":"GS","Atlantic/St_Helena":"SH","Atlantic/Stanley":"FK","Australia/ACT":"AU","Australia/Adelaide":"AU","Australia/Brisbane":"AU","Australia/Broken_Hill":"AU","Australia/Canberra":"AU","Australia/Currie":"AU","Australia/Darwin":"AU","Australia/Eucla":"AU","Australia/Hobart":"AU","Australia/Lindeman":"AU","Australia/Lord_Howe":"AU","Australia/Melbourne":"AU","Australia/NSW":"AU","Australia/North":"AU","Australia/Perth":"AU","Australia/Queensland":"AU","Australia/South":"AU","Australia/Sydney":"AU","Australia/Tasmania":"AU","Australia/Victoria":"AU","Australia/West":"AU","Australia/Yancowinna":"AU","Brazil/Acre":"BR","Brazil/DeNoronha":"BR","Brazil/East":"BR","Brazil/West":"BR","Canada/Atlantic":"CA","Canada/Central":"CA","Canada/Eastern":"CA","Canada/Mountain":"CA","Canada/Newfoundland":"CA","Canada/Pacific":"CA","Canada/Saskatchewan":"CA","Canada/Yukon":"CA","Chile/Continental":"CL","Cuba":"CU","Egypt":"EG","Eire":"IE","Europe/Amsterdam":"NL","Europe/Andorra":"AD","Europe/Astrakhan":"RU","Europe/Athens":"GR","Europe/Belfast":"GB","Europe/Belgrade":"RS","Europe/Berlin":"DE","Europe/Bratislava":"SK","Europe/Brussels":"BE","Europe/Bucharest":"RO","Europe/Budapest":"HU","Europe/Busingen":"DE","Europe/Chisinau":"MD","Europe/Copenhagen":"DK","Europe/Dublin":"IE","Europe/Gibraltar":"GI","Europe/Guernsey":"GG","Europe/Helsinki":"FI","Europe/Isle_of_Man":"IM","Europe/Istanbul":"TR","Europe/Jersey":"JE","Europe/Kaliningrad":"RU","Europe/Kiev":"UA","Europe/Kirov":"RU","Europe/Kyiv":"UA","Europe/Lisbon":"PT","Europe/Ljubljana":"SI","Europe/London":"GB","Europe/Luxembourg":"LU","Europe/Madrid":"ES","Europe/Malta":"MT","Europe/Mariehamn":"AX","Europe/Minsk":"BY","Europe/Monaco":"MC","Europe/Moscow":"RU","Europe/Nicosia":"CY","Europe/Oslo":"NO","Europe/Paris":"FR","Europe/Podgorica":"ME","Europe/Prague":"CZ","Europe/Riga":"LV","Europe/Rome":"IT","Europe/Samara":"RU","Europe/San_Marino":"SM","Europe/Sarajevo":"BA","Europe/Saratov":"RU","Europe/Simferopol":"UA","Europe/Skopje":"MK","Europe/Sofia":"BG","Europe/Stockholm":"SE","Europe/Tallinn":"EE","Europe/Tirane":"AL","Europe/Ulyanovsk":"RU","Europe/Uzhgorod":"UA","Europe/Vaduz":"LI","Europe/Vatican":"VA","Europe/Vienna":"AT","Europe/Vilnius":"LT","Europe/Volgograd":"RU","Europe/Warsaw":"PL","Europe/Zagreb":"HR","Europe/Zaporozhye":"UA","Europe/Zurich":"CH","GB":"GB","Hongkong":"HK","Iceland":"IS","Indian/Antananarivo":"MG","Indian/Chagos":"IO","Indian/Christmas":"CX","Indian/Cocos":"CC","Indian/Comoro":"KM","Indian/Kerguelen":"TF","Indian/Mahe":"SC","Indian/Maldives":"MV","Indian/Mauritius":"MU","Indian/Mayotte":"YT","Indian/Reunion":"RE","Iran":"IR","Israel":"IL","Jamaica":"JM","Japan":"JP","Libya":"LY","Mexico/BajaNorte":"MX","Mexico/BajaSur":"MX","Mexico/General":"MX","NZ":"NZ","Navajo":"US","PRC":"CN","Pacific/Apia":"WS","Pacific/Auckland":"NZ","Pacific/Bougainville":"PG","Pacific/Chatham":"NZ","Pacific/Chuuk":"FM","Pacific/Easter":"CL","Pacific/Efate":"VU","Pacific/Enderbury":"KI","Pacific/Fakaofo":"TK","Pacific/Fiji":"FJ","Pacific/Funafuti":"TV","Pacific/Galapagos":"EC","Pacific/Gambier":"PF","Pacific/Guadalcanal":"SB","Pacific/Guam":"GU","Pacific/Honolulu":"US","Pacific/Johnston":"US","Pacific/Kanton":"KI","Pacific/Kiritimati":"KI","Pacific/Kosrae":"FM","Pacific/Kwajalein":"MH","Pacific/Majuro":"MH","Pacific/Marquesas":"PF","Pacific/Midway":"UM","Pacific/Nauru":"NR","Pacific/Niue":"NU","Pacific/Norfolk":"NF","Pacific/Noumea":"NC","Pacific/Pago_Pago":"AS","Pacific/Palau":"PW","Pacific/Pitcairn":"PN","Pacific/Pohnpei":"FM","Pacific/Ponape":"FM","Pacific/Port_Moresby":"PG","Pacific/Rarotonga":"CK","Pacific/Saipan":"MP","Pacific/Tahiti":"PF","Pacific/Tarawa":"KI","Pacific/Tongatapu":"TO","Pacific/Truk":"FM","Pacific/Wake":"UM","Pacific/Wallis":"WF","Pacific/Yap":"FM","Poland":"PL","Portugal":"PT","ROC":"TW","ROK":"KR","Singapore":"SG","Turkey":"TR","US/Alaska":"US","US/Aleutian":"US","US/Arizona":"US","US/Central":"US","US/East-Indiana":"US","US/Eastern":"US","US/Hawaii":"US","US/Indiana-Starke":"US","US/Michigan":"US","US/Mountain":"US","US/Pacific":"US"};
 const regions=[
  ['US PR GU VI MP AS UM','samsung pixel one moto fire'],
  ['CA GB','samsung pixel moto mi'],
  ['AU','samsung pixel oppo moto'],
  ['MX BR AR','samsung moto mi'],
  ['CL CO PE','samsung mi moto honor'],
  ['ES IT PL','samsung mi oppo moto'],
  ['DE FR IE NL','samsung mi pixel honor'],
  ['IN','vivo oppo mi samsung realme moto'],
  ['ID TH VN','samsung oppo mi vivo'],
  ['PH PK','samsung infinix oppo vivo mi'],
  ['NG KE','samsung tecno infinix mi'],
  ['ZA','samsung honor huawei mi'],
  ['JP','pixel samsung sony oppo']
 ];
 function localOrder(){
   let country='';
   try{country=zoneCountry[Intl.DateTimeFormat().resolvedOptions().timeZone]}catch{}
   if(!country){
     for(const lang of navigator.languages?.length?navigator.languages:[navigator.language]){
       try{country=new Intl.Locale(lang).region}catch{}
       if(country)break;
     }
   }
   const list=regions.find(([codes])=>codes.split(' ').includes(country||'US'));
   return list?list[1].split(' '):[];
 }
 const hints=navigator.userAgentData,ua=navigator.userAgent||'';
 const androidPlatform=p=>/^android$/i.test(p);
 const isAndroid=hints?.platform?androidPlatform(hints.platform):/\bAndroid\b/i.test(ua);
 by('transfer').hidden=isAndroid||/iPhone|iPod|iPad/i.test(ua)||navigator.maxTouchPoints>0;
 const versions=['17','16','15','14','13','12L','12','11','10','9','8.1','8.0'];
 for(const v of versions)os.add(new Option(v,v));
 const regional=localOrder();
 let ordered=[];
 function orderDevices(suggested=[]){
   const next=[...new Set([...suggested,...regional,...Object.keys(names)])];
   if(next.join()===ordered.join())return;
   const value=device.value;
   const placeholder=device.options[0];
   device.replaceChildren(placeholder,...next.map(k=>new Option(names[k],k)));
   device.value=value;
   ordered=next;
 }
 orderDevices();
 function androidVersion(value){
   if(typeof value!=='string'||!/^\d{1,2}(?:\.\d+){0,3}$/.test(value))return '';
   const [main,minor=0]=value.split('.').map(Number);
   if(main<4||main>25)return '';
   if(main===8)return minor===1?'8.1':'8.0';
   return main===12&&minor===1?'12L':String(main);
 }
 // The Android version behind each Fire OS release is documented by Amazon.
 const fireOS={kftuwi:'11',kfsnwi:'11',kfrawi:'11',kfrapwi:'11',kfraswi:'11',kfquwi:'11',
   kftrwi:'9',kftrpwi:'9',kfonwi:'9',kfmawi:'9',kfmuwi:'9',kfkawi:'9'};
 function parseAndroidUserAgent(){
   const android=ua.match(/\bAndroid(?:[ /]+(\d+(?:\.\d+)*))?(?:;\s*([^)]*))?(?=\)|$)/i);
   const tokens=(android?.[2]||'').split(';').map(t=>t.split(/\s+Build\//i)[0].trim()).filter(Boolean);
   const model=tokens.find(t=>family(t));
   // Chrome, Samsung Internet, and WebView reduce to "Android 10; K".
   // Firefox can also report Android 10 for other versions.
   let version=androidVersion(android?.[1]);
   if(version==='10'&&(!model||tokens.some(t=>/^k$/i.test(t))))version='';
   // Some embedded browsers expose a separate device / release tuple.
   const ig=ua.match(/\bInstagram\s+[\d.]+\s+Android\s*\((\d+)\/([\d.]+);[^;]*;[^;]*;\s*([^;]+);\s*([^;)]+)/i);
   const fb=/\bFB(?:AN|_IAB)\//i.test(ua);
   const socialModel=ig?.[4]||(fb&&ua.match(/\bFBDV\/([^;\]]+)/i)?.[1]);
   const vendor=ig?.[3]||(fb&&ua.match(/\bFB(?:BD|MF)\/([^;\]]+)/i)?.[1]);
   const socialVersion=androidVersion(ig?.[2]||(fb&&ua.match(/\bFBSV\/([\d.]+)(?=[;\]])/i)?.[1]));
   if(ig?.[1]==='32'&&socialVersion==='12')version='12L';
   else if(!version)version=socialVersion;
   const extra=[socialModel,vendor].filter(Boolean).map(v=>v.replaceAll('_',' ')).find(v=>family(v));
   const raw=model||extra||tokens.find(t=>/^(?:CPH|RMX|V)\d{4}$|^\d{7,}[a-z]/i.test(t))||'';
   return {model:raw,version};
 }
 // Weak signals can shorten the list search. Never turn a browser name or
 // a shared model prefix into a selected phone or Android release.
 function likely(model){
   if(/^cph\d/i.test(model))return ['one','oppo','realme'];
   if(/^rmx\d/i.test(model))return ['realme','oppo'];
   if(/^v\d{4}$/i.test(model))return ['vivo'];
   if(/^\d{7,}[a-z]/i.test(model))return ['mi'];
   if(/\bSamsungBrowser\//i.test(ua))return ['samsung'];
   if(/\b(?:MiuiBrowser|MiBrowser)\//i.test(ua))return ['mi'];
   if(/\bHuaweiBrowser\//i.test(ua))return ['huawei','honor'];
   if(/\bHeyTapBrowser\//i.test(ua))return ['oppo','realme','one'];
   if(/\bVivoBrowser\//i.test(ua))return ['vivo'];
   if(/\bSilk\//i.test(ua))return ['fire'];
   return [];
 }
 const locked=new Set();
 for(const control of [device,os]){
   // Keep an open native menu stable while a high-entropy hint is pending.
   for(const event of ['pointerdown','keydown','change'])control.addEventListener(event,()=>locked.add(control));
 }
 function accept(model,version){
   const k=family(model);
   if(!locked.has(device)){
     orderDevices(k?[k]:likely(model));
     if(k){
       device.value=k;
       miAndroidOne=k==='mi'&&/^(?:xiaomi )?mi a[123](?: lite)?$/i.test(model.trim());
     }
   }
   if(!locked.has(os)&&(!locked.has(device)||!k||device.value===k)){
     const v=version||(k==='fire'?fireOS[model.toLowerCase()]:'');
     if(v){
       if(![...os.options].some(o=>o.value===v)){
         const lower=[...os.options].find(o=>o.value&&release(o.value)<release(v));
         os.add(new Option(v,v),lower||null);
       }
       os.value=v;
     }
   }
   applyDevice();
 }
 let checked=false;
 guide.addEventListener('toggle',async()=>{
   if(!guide.open||checked||!isAndroid)return;
   checked=true;
   const base=parseAndroidUserAgent();
   accept(base.model,base.version);
   if(!hints?.getHighEntropyValues)return;
   try{
     const data=await hints.getHighEntropyValues(['model','platformVersion']);
     if(!data||data.platform&&!androidPlatform(data.platform)||locked.size===2)return;
     const model=typeof data.model==='string'?data.model.trim():'';
     const useModel=family(model)||(!base.model&&model!=='K') ? model : base.model;
     const osHint=androidVersion(data.platformVersion);
     if(!osHint&&!useModel)return;
     accept(useModel,osHint||base.version);
   }catch{ /* Some browsers return no hints. The controls still work. */ }
 });
 function pickMode(mode){
   locked.add(device);locked.add(os);chosenPrompt=mode;
   reached(mode);
   if(mode==='blocked')restoreBlocker=true;
   showPictures(os.value);
 }
 by('promptChoice').onchange=()=>pickMode(by('promptChoice').value);
 for(const jump of box.querySelectorAll('[data-go]'))jump.onclick=()=>{pickMode(jump.dataset.go);showStep(1)};
 device.onchange=os.onchange=e=>{
   if(e.target===device){miAndroidOne=false;restoreBlocker=false}
   if(chosenPrompt==='blocked'&&(device.value!=='samsung'||parseInt(os.value,10)<14))chosenPrompt='';
   applyDevice();
 };
 variant.onchange=()=>{locked.add(device);locked.add(os);renderPath();showPictures(os.value)};
 applyDevice();
 if(tag!=='en')fetch(folder+'layout.json').then(res=>res.ok?res.json():null).then(layout=>{
   if(!layout||!Object.values(layout).every(a=>Array.isArray(a)&&a.length===6&&a.every(Number.isFinite)))return;
   frames=layout;
   showPictures(os.value);
 }).catch(()=>{}); // Keep the same-version original offline.
 const pages=[...box.querySelectorAll(':scope>section')],tabs=[...box.querySelectorAll('.progress button')];
 let current=0;
 function showStep(n,focus=true){
   current=n;
   if(n)reached(['','permission','install'][n]);
   pages.forEach((p,i)=>{p.hidden=i!==n;if(i===n)tabs[i].setAttribute('aria-current','step');else tabs[i].removeAttribute('aria-current')});
   by('backStep').hidden=n===0;
   by('nextStep').hidden=n===1&&!by('fallback').hidden;
   by('nextStep').textContent=['Next · Permission →','Next · Install →','Done'][n];
   if(focus){
     const h=pages[n].querySelector('h2');h.tabIndex=-1;h.focus({preventScroll:true});
     if(guide.getBoundingClientRect().height>innerHeight-32)box.querySelector('.progress').scrollIntoView({block:'start'});
     else guide.scrollIntoView({block:'nearest'});
   }
 }
 tabs.forEach((b,n)=>b.onclick=()=>showStep(n));
 by('skip').onclick=()=>showStep(2);
 by('backStep').onclick=()=>showStep(current-1);
 by('nextStep').onclick=()=>{if(current===2){guide.open=false;primary.setAttribute('aria-expanded','false');primary.focus();showStep(0,false)}else showStep(current+1)};
 showStep(0,false);
}

// Keep the menu language-independent for screenshot matching. The public
// message inventory calls these same builders for each manufacturer and OS.
const standard='Apps → Special app access → Install unknown apps';
const legacy='Apps & notifications → Advanced → Special app access → Install unknown apps';
const recent='Security & privacy → More security & privacy → Installation sources';
const previous='Password & security → System security → Installation sources';
const settingsSearch='Search Settings';
const support={
  samsung:['https://www.samsung.com/us/support/troubleshoot/TSG10001914/','Samsung’s illustrated guide'],
  pixel:['https://support.google.com/pixelphone/answer/7391672?hl=en','Google’s Pixel guide'],
  oppo:['https://oppo-parts.trackit.co.in/self-support/topics/app-troubleshooting/enable-unknown-source-installations','See the steps on a Reno16 5G'],
  realme:['https://www.realme.com/in/support/kw/doc/2042391','realme installation guide'],
  tecno:['https://www.youtube.com/watch?v=DbeDziAe1V8&t=19s','Watch on a TECNO Spark 20 Pro Plus'],
  infinix:['https://www.youtube.com/watch?v=LAKN6TLoTvI&t=19s','Watch on an Infinix HOT 60i 5G'],
  itel:['https://www.youtube.com/watch?v=yG01-O0FqQY','Watch an itel example'],
  zte:['https://www.youtube.com/watch?v=OdtbZKWk1sA&t=18s','Watch on a ZTE Blade A36'],
  nothing:['https://www.youtube.com/watch?v=9JaE8_yAIk8&t=18s','Watch on a Nothing Phone (4a)'],
  nokia:['https://www.youtube.com/watch?v=rbWQASbspu4','Watch on an HMD Pulse+'],
  huawei:['https://consumer.huawei.com/ae-en/support/content/en-us00696141/','Huawei support']
};
export function options(key,version){
  if(key==='samsung'){
    const recent='Security and privacy → More security settings → Install unknown apps';
    const older='Biometrics and security → Install unknown apps';
    const apps='Apps → ⋮ → Special access → Install unknown apps';
    const lock='Lock screen and security → Install unknown apps';
    if(!version)return [[settingsSearch],[recent],[older],[apps]];
    if(version===8)return [[older],[lock],[apps],[settingsSearch]];
    if(version<=12)return [[older],[apps],[settingsSearch]];
    if(version===13)return [['Security and privacy → Install unknown apps'],[settingsSearch]];
    return [[recent],[settingsSearch]];
  }
  if(key==='fire')return [['Security & Privacy → Apps from Unknown Sources']];
  if(key==='mi')return [
    ['Security & privacy → More security & privacy → Special permissions → Install unknown apps','https://www.mi.com/global/support/faq/details/KA-06974/'],
    ['Privacy protection → Special permissions → Install unknown apps','https://www.mi.com/my/support/article/KA-33144/'],
    ['Additional settings → Privacy → Special app access → Install unknown apps','https://www.mi.com/sg/support/faq/details/KA-06974/'],
    [legacy]
  ];
  if(['one','realme','oppo'].includes(key)){
    const routes=[[recent],[previous]];
    if(key==='one'){
      const url='https://service.oneplus.com/content/dam/support/user-manuals/';
      routes[0].push(url+'common/OxygenOS_14.0_User_Manual.pdf#page=116');
      routes[1].push(url+(version===12?'en/OnePlus_Android_12_system_introduce_V1.0_20220525.pdf#page=31':'en/OnePlus_Android_13_system_introduce.pdf#page=22'));
    }
    if(key==='one')routes.push(['Apps & notifications → Special app access → Install unknown apps']);
    else routes.push(['Security → Unknown source installations']);
    if(key==='realme')routes.push([standard],['Apps & notifications → Special app access → Install unknown apps']);
    return routes;
  }
  if(['pixel','sony','moto','nokia','asus','zte','nothing','any'].includes(key))return [[standard],[legacy]];
  if(['infinix','tecno'].includes(key))return [['App management → Special app access → Install unknown apps'],[legacy]];
  if(['honor','huawei'].includes(key))return [['Security → More settings → Install apps from external sources'],['Security & privacy → More settings → Install apps from external sources'],...(key==='huawei'&&version===10?[['Apps → Apps → Petal Search → Permissions → In-app installations',null,'Petal Search']]:[])];
  if(key==='vivo')return [[standard],['More settings → Permission management → Install unknown apps']];
  return [];
}
// Keep pictures attached to the tap they illustrate, even when a vendor
// adds a row in the middle or the player changes the selected path.
const menuRoles={
  Apps:'Apps','Apps & notifications':'Notifications',Advanced:'Advanced',
  'App management':'Management','Special app access':'Special','Special access':'Access',
  'Security and privacy':'GalaxySecurity','Biometrics and security':'Biometrics',
  'More security settings':'GalaxyMore','Install unknown apps':'Install',
  'Security & privacy':'Privacy','More security & privacy':'MorePrivacy',
  'Password & security':'Password','System security':'System',
  'Installation sources':'Install','Unknown source installations':'Install',
  'Privacy protection':'Protection','Special permissions':'Permissions',
  Security:'Security','More settings':'More','Install apps from external sources':'External',
  'Security & Privacy':'FireSecurity','Apps from Unknown Sources':'FireInstall'
};
export function permissionSteps(key,major,route){
  const [path,url]=route||[];
  const search=!path||path===settingsSearch;
  let link=support[key];
  if(key==='samsung'){
    if(major===9)link=['https://www.youtube.com/watch?v=HaK6DhcorS4','Watch on a Galaxy S10 with Android 9'];
    else if(path.startsWith('Lock screen and security'))link=['https://content.syndigo.com/asset/1d72b7b3-1ef0-4210-b5b7-5e3c56af61e3/original.pdf#page=172','Galaxy S7 manual (PDF)'];
    else if(major&&major<14)link=null;
  }
  if(key==='zte'&&path===legacy)link=['https://support.ztedevices.com/en-gl/application-installation-failure/','ZTE installation guide'];
  if(major&&major<14&&['nothing','infinix','tecno'].includes(key))link=null;
  if(key==='oppo'&&path!==recent)link=path.startsWith('Security →')?['https://www.techbone.net/oppo/smartphone/install-unknown-apps','See ColorOS 11 steps']:null;
  if(key==='nokia'&&path===legacy)link=['https://www.youtube.com/watch?v=ZJU5fvZG7IM','Watch on a Nokia G20'];
  if(url)link=[url,key==='one'?'OnePlus manual (PDF)':'Xiaomi’s guide'];
  const direct=path===legacy&&major===9;
  const steps=direct?path.replace('Advanced → ',''):path;
  const displayPath=search?'Search Settings for Install unknown apps':'Settings → '+steps;
  const kind=path===standard?'apps':path===legacy?'legacy':search?'search':
    path.includes('Special app access')||key==='vivo'?(major&&major<12?'specialOld':'special'):'custom';
  const items=[];
  const step=(text,role)=>items.push([text,role]);
  if(search){
    step('Open <b>Settings</b> and tap the magnifying glass.','Search');
    step('Type <b>Install unknown apps</b>.'+(key==='samsung'?'':'<small>No results? Try <b>Installation sources</b> or <b>Install apps from external sources</b>.</small>'));
    step(key==='itel'?'Tap the matching result. In <b>Special app access</b>, look under <b>General</b> for <b>Install unknown apps</b>.':'Tap the matching result. If it opens a longer list, tap the same name again.');
  }else{
    for(const [i,label] of steps.split(' → ').entries()){
      let text=(i===0?'Open <b>Settings</b> and tap ':['Special app access','More security settings','More security & privacy','Special permissions'].includes(label)?'Scroll down and tap ':'Tap ')+'<b>'+label+'</b>.';
      if(label==='Apps'&&i===1)text='Tap <b>Apps</b> again.';
      if(label==='Permissions'&&path.includes('Petal Search'))text='In <b>App info</b>, tap <b>Permissions</b>.';
      if(label==='Unknown source installations'||(label==='Installation sources'&&major===12&&key==='one'))text='Under <b>App installation</b>, tap <b>'+label+'</b>.';
      if(label==='Advanced')text='Tap <b>Advanced</b> near the bottom.<small>Already see <b>Special app access</b>? Skip this step.</small>';
      if(label==='⋮')text='Tap the <b>three dots</b> at the top right.';
      if(direct&&label==='Special app access')text+='<small>If it’s hidden, tap <b>Advanced</b> first.</small>';
      if(key==='infinix'&&label==='Advanced')text='Tap <b>Advanced</b> or <b>Advanced options</b> if you see it.';
      if(key==='infinix'&&label==='Special app access')text+=' It may say <b>Special access</b>.';
      step(text,menuRoles[label]);
    }
  }
  const app=key==='samsung'?'Chrome or My Files':key==='fire'?'Silk Browser or Files':key==='mi'?'Chrome or File Manager':key==='huawei'?'Browser or Files':'Chrome or Files';
  const sameRow=['samsung','oppo','one','realme'].includes(key)&&(!major||major>=11);
  const petal=path?.includes('Petal Search');
  if(petal)link=['https://consumer.huawei.com/ph/support/content/en-us15817087/','Huawei’s illustrated steps'];
  if(!petal)step((sameRow?'Find':'Tap')+' the app that opened the file.<small>Use the name in the message, like '+app+'.</small>','Source');
  return {path:displayPath,kind,items,link};
}
