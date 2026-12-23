/* The track chooser, race results, intermissions, and shared posters reuse
   the same 640 × 360 photographs. Paint the lettering on the existing faces.
   A separate transparent layer keeps the small original images cacheable. */
import { canvasFont, locale, t } from './index.js';
import edition from '../core/edition.js';

const store = edition === 'store';
const navy = '#061936', yellow = '#ffdc45', cream = '#fff2cc';
// Source, center, width, height, slope, background and ink.
const panels = {
  'silicon-valley': [
    ['START-UP LINE', 495,98,132,24,.05,navy,'#ffe034'],
  ],
  'boring-tunnel': [
    ['AFFORDABLE HOUSING',174,127,146,17,.146,'#87461a',cream],
    ['SOME ASSEMBLY REQUIRED',173,151,148,18,.1,'#271520',cream],
    ['VACUUM SOLD SEPARATELY',237,239,51,11,-.04,'#755134',cream],
  ],
  'burning-circuit': [
    ['FULLY VESTED',321,store ? 88 : 89,90,16,-.08,'#ffdac9','#cb4330'],
    ['BURN RATE: 100%',303,store ? 284 : 275,61,10,.025,'#854736',cream],
    ...store ? [] : [['OUT OF OFFICE SINCE 1998',618,224,58,17,-.09,'#f9bc62','#4e1519',2],
      ['- LARRY & SERGEY',618,239,56,9,-.09,'#f9bc62','#4e1519']],
  ],
  'capitol-hill': [
    ['NO REFLECTING',192,171,58,10,.06,'#265028',cream],
    ['HOW DO I EMAIL A PDF?',451,192,30,12,-.04,'#eddfcc',navy,2],
    ['AMERICANS FOR AMERICA',489,73,68,13,.11,'#ffce98','#522912'],
  ],
  'crypto-cove': [
    ['ALL-TIME HIGH',524,185,78,13,-.057,'#3d2616',yellow],
    ['NUMBER GO UP',336,122,56,13,.2,'#00a94e','#fff'],
  ],
  'datacenter-dash': [
    ['PEAKER PLANT 2',99,128,101,10,-.026,'#eff7fc',navy],
    ['ALWAYS PEAKING',101,136,92,6,-.026,'#eff7fc','#c96246'],
  ],
  'international-waters': [
    ['SOVEREIGN IMMUNITY',264,233,126,24,-.49,'#e0f4fa',navy],
    ['CROWN DEPENDENCY',185,190,67,11,.14,navy,'#b9eaef'],
    ['NOW ENTERING THE SEASTEAD',506,294,127,9,.178,'#062236','#caf2ff'],
    ['EST. TUESDAY — POP. 9',506,302,127,9,.178,'#062236',yellow],
  ],
  'mars-colony': [
    ['RAPID UNSCHEDULED DISASSEMBLY',376,248,87,23,-.04,'#ffebd2','#36100f',2],
    ['(A SUCCESS)',377,269,84,14,.04,'#ffebd2','#00963b'],
    ['MARS: ONE WAY',136,261,50,11,-.03,'#efc18d','#22462f'],
    ['RETURN TRIP SOLD OUT',136,299,50,7,-.03,'#fff2bb','#b22f17'],
    ['LAUNCH COMPLEX',264,300,65,8,-.02,'#2e1415',cream],
  ],
  'singularity-speedway': [
    ['HOW CAN I HELP YOU TODAY?',307,33,126,41,0,'#e5e8ff',navy,2],
    ['OFFICIAL BENCHMARK FORECAST',519,171,114,7,0,'#171632','#59efe7'],
    ['AGI IN {count} LAPS',519,184,114,17,.01,'#171632',yellow],
    ['YOUR JOB IS SAFE (UNTIL FRIDAY)',524,312,137,36,.257,'#472c35',yellow,2],
    ['AI BENCHMARK RESULTS',110,307,250,40,-.403,'#090a2e',yellow],
    ['(ALL SCORES SELF-REPORTED)',110,346,250,32,-.48,'#090a2e','#fff'],
  ],
  'wework-memorial': [
    ['HOT DESKS',140,138,142,23,-.01,'#861835',cream],
    ['EXPRESS  »',352,136,180,26,0,'#055047',cream],
    ['DO WHAT YOU LOVE',360,154,65,5,0,'#24172e','#ff9cb7'],
  ],
};

const layers = new Map();
function draw(id) {
  if (locale === 'en' || !Object.hasOwn(panels,id)) return;
  const canvas = document.createElement('canvas');
  canvas.width = 640; canvas.height = 360;
  const g = canvas.getContext('2d');
  if (!g) return;
  let changed = false;
  for (const [source,x,y,w,h,slope,bg,ink,n] of panels[id]) {
    const target = t(source);
    if (target === source) continue;
    const text = t(source, { count:2 });
    g.save();
    g.translate(x,y); g.transform(1,slope,0,1,0,0);
    g.fillStyle = bg; g.fillRect(-w/2,-h/2,w,h);
    g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.direction = locale === 'ar' ? 'rtl' : 'ltr';
    const words = text.split(' ');
    let rows = [text];
    if (n === 2 && words.length > 1) {
      const half = Math.ceil(words.length / 2);
      rows = [words.slice(0,half).join(' '),words.slice(half).join(' ')];
    }
    const pitch = h / rows.length;
    g.font = canvasFont(`${Math.max(4,pitch * .8)}px "Luckiest Guy", sans-serif`);
    for (let i = 0; i < rows.length; i++) {
      const metrics = g.measureText(rows[i]);
      const dy = (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2;
      g.fillText(rows[i],0,(i + .5) * pitch - h / 2 + dy,w - 3);
    }
    g.restore();
    changed = true;
  }
  return changed ? canvas : null;
}

export function lettering(id) {
  if (!layers.has(id)) {
    const layer = draw(id);
    const url = layer?.toDataURL();
    layers.set(id,layer ? { image:layer, url, css:'url("' + url + '")' } : {});
  }
  return layers.get(id);
}
/** A track's picture for a card (.track-thumb): the photo, and in other languages its painted signs over it.
    Real pictures, decoded before they are drawn: as backgrounds, all thirteen stayed empty on a 4K TV with iPadOS 18.7,
    though every file had arrived, and nothing told the game. A real picture that fails is in the reports (src/core/tally.js).
    It is asked for once more, and after that the card shows its own color. */
export function trackPicture(track) {
  if (!track.thumb) return [];
  const picture = (src, again) => {
    const img = document.createElement('img');
    img.alt = ''; img.draggable = false; img.decoding = 'sync';
    img.onerror = () => {
      if (again) { again = false; setTimeout(() => { img.src = src; }, 1000); return; }
      img.remove();
    };
    img.src = src;
    return img;
  };
  const signs = lettering(track.id).url;
  return [picture(track.thumb, true), signs && picture(signs)].filter(Boolean);
}
