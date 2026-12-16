#!/usr/bin/env node
/* The App Store edition's portraits: each company logo on a shirt, cap, or chain becomes an invented emblem
   (docs/native/app-store-edition.md). Reads assets/portraits, writes editions/store/files/assets/portraits.
   Everything is in portrait pixels (320 x 320). `clear` refills a region from the cloth around it (a smooth fill, or a
   seamless copy of cloth at an offset), then `art` (SVG, drawn at 8x and scaled down) goes on top. Only pixels inside
   `mask` ever change, so a face stays what it was: the files are lossless, and every run reads them back and proves it.
   Needs ImageMagick and rsvg-convert.
   Usage: node tools/gen-store-portraits.mjs [racer id] …        after a portrait in assets/ has changed */
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const rocket = (body, fin, flame, line = '#1d2434') => `<path d="M-4.2 9 C-5 13 -2 15 0 20 C2 15 5 13 4.2 9Z" fill="${flame}"/><path d="M0 8.5 C-1.6 12 -.8 13 0 16 C.8 13 1.6 12 0 8.5Z" fill="#ffe08a"/>
<path d="M-5.6 1.5 C-10 4 -11 8 -10.4 12 L-4.8 8.4Z M5.6 1.5 C10 4 11 8 10.4 12 L4.8 8.4Z" fill="${fin}" stroke="${line}" stroke-width=".7" stroke-linejoin="round"/>
<path d="M0 -17 C6.5 -11 8 -3 5.2 9.4 L-5.2 9.4 C-8 -3 -6.5 -11 0 -17Z" fill="${body}" stroke="${line}" stroke-width=".7"/><path d="M0 -17 C3.6 -13.6 5.4 -10.6 6.2 -7.4 L-6.2 -7.4 C-5.4 -10.6 -3.6 -13.6 0 -17Z" fill="${fin}"/>
<circle cy="-1.6" r="3.5" fill="#f4f1e8"/><circle cy="-1.6" r="2.4" fill="#7fc7ef"/>`;
const ART = {
  elon: { mask: [['ellipse', 171, 257, 228.5, 313], ['rect', 219, 271, 232, 285]], clear: [[['rect', 219, 272, 231, 284], [2, 13]]],
    art: `<g filter="url(#sh)"><circle cx="198.7" cy="285.3" r="24.9" fill="#e9e4db"/></g><radialGradient id="p" cx=".38" cy=".3" r=".9"><stop offset="0" stop-color="#f7f3ec"/><stop offset=".7" stop-color="#e6e0d6"/><stop offset="1" stop-color="#c9c1b5"/></radialGradient>
    <circle cx="198.7" cy="285.3" r="24.6" fill="url(#p)"/><circle cx="198.7" cy="285.3" r="21.7" fill="none" stroke="#8d877d" stroke-width=".9" stroke-dasharray="1.7 1.5"/>
    <g transform="translate(198.4 284.6) rotate(28) scale(1.02)" filter="url(#thread)">${rocket('#26407e', '#d23b32', '#f58a2c')}</g>` },
  sam: { mask: [['ellipse', 181, 276, 217.5, 315]],
    art: `<g filter="url(#sh)"><circle cx="199" cy="295.3" r="15.6" fill="#23262a"/></g><radialGradient id="p" cx=".36" cy=".28" r=".95"><stop offset="0" stop-color="#fff"/><stop offset=".7" stop-color="#eef0ee"/><stop offset="1" stop-color="#bcc3c0"/></radialGradient><circle cx="199" cy="295.3" r="14.5" fill="url(#p)"/>
    <g transform="translate(199 296.4)" fill="#1c1f22"><path d="M-2.9 -5.2 C-8 -1.6 -10.4 3 -9.2 6.6 C-8.3 9.2 -5 9.7 0 9.7 C5 9.7 8.3 9.2 9.2 6.6 C10.4 3 8 -1.6 2.9 -5.2Z"/><path d="M-3 -6.1 L-5 -10 C-3.4 -11.3 -2 -9.6 0 -10.6 C2 -9.6 3.4 -11.3 5 -10 L3 -6.1Z"/><rect x="-3.7" y="-6.5" width="7.4" height="1.9" rx=".95" fill="#c99a3a"/>
    <path d="M2.8 -.5 C2.2 -1.9 -2.7 -2.2 -2.8 .2 C-2.9 2.6 2.9 1.8 2.9 4.4 C2.9 6.9 -2.4 6.7 -3 4.9 M0 -2.7 V7.8" fill="none" stroke="#fff" stroke-width="1.35" stroke-linecap="round"/></g><path d="M188 288 A13.5 13.5 0 0 1 199 281.6" stroke="#fff" stroke-width="1.6" fill="none" stroke-linecap="round" opacity=".9"/>` },
  zuck: { mask: [['rect', 135, 289, 176, 320]], clear: [[['rect', 139, 291, 172, 317], [33, -2]]],
    art: `<linearGradient id="p" x1="0" y1="0" x2=".6" y2="1"><stop offset="0" stop-color="#5db4ff"/><stop offset=".5" stop-color="#1f78e0"/><stop offset="1" stop-color="#1250a8"/></linearGradient>
    <g filter="url(#gloss)" stroke="url(#p)" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M155.4 305 C156 310.5 160 314 164.6 312.6 C168.8 311.2 168.6 306 165.2 305.6 C162.8 305.4 162 307.6 163.2 308.8" stroke-width="2.5"/>
    <path d="M152.8 298.4 L147.8 297.2 L145.2 293.6 M157.8 298.4 L162.8 297.2 L165.4 293.6 M153 304.4 L148 305.6 L145.4 309.6 M157.4 303.8 L161.6 302.6 L165 301.2" stroke-width="2.3"/><path d="M145.2 293.6 l-1.9 -.5 M145.2 293.6 l.1 -2 M165.4 293.6 l1.9 -.5 M165.4 293.6 l-.1 -2 M145.4 309.6 l-2 .2 M145.4 309.6 l.6 1.9" stroke-width="1.3"/>
    <ellipse cx="155.3" cy="301.2" rx="3.7" ry="6" fill="url(#p)" stroke="none"/><path d="M155.3 288.8 C159 288.8 160.6 291.6 159.6 294 C158.8 296 157.2 297.2 155.3 297.2 C153.4 297.2 151.8 296 151 294 C150 291.6 151.6 288.8 155.3 288.8Z" fill="url(#p)" stroke="none"/></g>
    <circle cx="152.4" cy="291.8" r="1.15" fill="#fff"/><circle cx="158.2" cy="291.8" r="1.15" fill="#fff"/><circle cx="152.4" cy="291.6" r=".6" fill="#111"/><circle cx="158.2" cy="291.6" r=".6" fill="#111"/>` },
  bezos: { mask: [['rect', 182, 294, 217, 317]], clear: [[['rect', 184, 296, 215, 314.5], [0, -26]]],
    art: `<g fill="none" stroke="#f0812f" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round" filter="url(#thread)"><path d="M199.6 296.4 L210 300 L210 309.6 L199.6 314 L189.2 309.6 L189.2 300Z"/><path d="M189.2 300 L199.6 303.8 L210 300 M199.6 303.8 V314"/><path d="M194.4 298.2 L204.8 301.9 V305.4" stroke-width="1.7" stroke="#ffc07a"/></g>` },
  jensen: { mask: [['rect', 175, 275.5, 220.5, 299]], clear: [[['rect', 177.5, 278.4, 218.4, 296.6, 1.5], null]],
    art: `<g transform="translate(198.2 287.4) rotate(1.5)" filter="url(#thread)"><path d="M-18.6 -8 H-16.4 V8.4 H-18.6Z" fill="#cdd2d6"/><rect x="-16.4" y="-6.8" width="34" height="12.6" rx="1.4" fill="#4c9a3f"/><rect x="-14.9" y="-5.4" width="31" height="9.8" rx="1" fill="#2b3430"/>
    ${[-7.4, 8.4].map(x => `<circle cx="${x}" cy="-.5" r="4.6" fill="#c9cfd2"/><circle cx="${x}" cy="-.5" r="1.3" fill="#2b3430"/><path d="M${x} -.5 m0 -1.4 q2.4 -1.6 1.4 -3 M${x} -.5 m1.4 .4 q2.6 .6 2.4 2 M${x} -.5 m-.5 1.4 q-.6 2.6 -2 2.4 M${x} -.5 m-1.4 -.3 q-2.6 -1 -2.2 -2.4" stroke="#59636a" stroke-width="1" fill="none"/>`).join('')}
    <path d="M-12 7 H4" stroke="#f0c14b" stroke-width="2.1" stroke-dasharray="1.3 .7"/></g>` },
  satya: { mask: [['rect', 191, 271, 224, 300]], clear: [[['rect', 194, 273, 219.5, 298], null]],
    art: `<linearGradient id="p" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#e2f2ff"/><stop offset="1" stop-color="#7fc0ee"/></linearGradient><g transform="translate(207 285.6) rotate(4)" filter="url(#gloss)"><path d="M-8.2 7.2 A5 5 0 0 1 -8.6 -2.6 A5.4 5.4 0 0 1 -2.4 -6.2 A6.6 6.6 0 0 1 8 -2.8 A5.1 5.1 0 0 1 8.2 7.2Z" fill="url(#p)" stroke="url(#gold)" stroke-width="1.5" stroke-linejoin="round"/><path d="M-3.4 -1.6 A4.6 4.6 0 0 1 1.6 -4" stroke="#a9d6f5" stroke-width="1" fill="none" stroke-linecap="round"/></g>` },
  dario: { mask: [['rect', 169, 265.5, 222, 320]], clear: [[['ellipse', 171, 266, 219.5, 319.5], null]],
    art: `<g transform="translate(195.3 293) rotate(2)" filter="url(#thread)"><path d="M0 -21.4 C5.4 -17.4 11 -15.8 17.6 -15.8 C18.6 2 12.4 14.6 0 21.2 C-12.4 14.6 -18.6 2 -17.6 -15.8 C-11 -15.8 -5.4 -17.4 0 -21.4Z" fill="#e9642b"/><path d="M0 -17.4 C4.8 -14.2 9 -12.9 14.5 -12.7 C15 2 10 12 0 17.6 C-10 12 -15 2 -14.5 -12.7 C-9 -12.9 -4.8 -14.2 0 -17.4Z" fill="none" stroke="#ffb07a" stroke-width="1" stroke-dasharray="1.9 1.2"/>
    <path d="M-7.4 .4 L-2 6.2 L8 -6.2" fill="none" stroke="#fdf1dc" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round"/></g>` },
  demis: { mask: [['ellipse', 140.6, 273.2, 180.8, 313]],
    art: `<radialGradient id="p" cx=".38" cy=".28" r=".95"><stop offset="0" stop-color="#4a8ce4"/><stop offset=".6" stop-color="#2060c0"/><stop offset="1" stop-color="#123e8c"/></radialGradient><ellipse cx="160.8" cy="293" rx="19.1" ry="18.9" fill="url(#p)"/>
    <g transform="translate(160.8 293.6)" filter="url(#gloss)"><path d="M-9 13.4 V10.8 C-9 9.6 -8 9 -6.8 9 C-6.6 4.2 -2.6 2.6 -1.8 -.8 C-4 .8 -6.4 .6 -7.6 2.4 C-8.6 3.8 -10.6 3.4 -11 1.6 C-11.4 -.4 -9 -2.8 -8 -5.4 C-7.2 -7.6 -5.6 -9.6 -3.4 -10.6 L-3.6 -13.8 L-.4 -11.8 C5.4 -11.6 9 -7.2 9 -.6 C9 3.4 7.8 6 7.4 9 C8.4 9 9.4 9.6 9.4 10.8 V13.4Z" fill="url(#silver)"/></g>
    <circle cx="155.8" cy="286.6" r="1.05" fill="#16438f"/><path d="M162 283.8 C166.4 285 167.8 290 166 295.4" fill="none" stroke="#7d8793" stroke-width="1.1" stroke-linecap="round"/><path d="M153.2 303.2 H169" stroke="#7d8793" stroke-width=".9"/>` },
  trump: { mask: [['rect', 60, 269.5, 117, 299, -3.2]], clear: [[['rect', 62.6, 272.4, 115.4, 296, -3.2], null]],
    art: `<linearGradient id="p" x1="0" y1="0" x2="1" y2=".5"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".3" stop-color="#fff" stop-opacity="0"/><stop offset=".4" stop-color="#fff6d0" stop-opacity=".75"/><stop offset=".47" stop-color="#fff6d0" stop-opacity=".2"/><stop offset=".52" stop-color="#fff6d0" stop-opacity=".55"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#7a5410" stop-opacity=".16"/></linearGradient>
    <g transform="translate(89 284.2) rotate(-3.2)"><rect x="-26.6" y="-12" width="53.2" height="24" fill="url(#p)"/><rect x="-23.6" y="-9.2" width="47.2" height="18.4" rx="1.6" fill="none" stroke="#8a6220" stroke-width=".8" opacity=".75"/><rect x="-23" y="-8.6" width="47.2" height="18.4" rx="1.6" fill="none" stroke="#fff0b8" stroke-width=".5" opacity=".7"/></g>` },
  cook: { mask: [['rect', 185, 275, 217, 311]], clear: [[['rect', 187.5, 277, 214, 308], null]],
    art: `<g transform="translate(200.6 292.6) rotate(-14)" filter="url(#thread)"><path d="M-13.6 1.2 C-13.8 -5 -6.6 -8.4 .4 -8.3 C7.6 -8.2 13.8 -4.8 13.6 1.4 C13.4 6.4 8.6 8 0 8 C-8.6 8 -13.4 6.2 -13.6 1.2Z" fill="#a3a5a4"/><path d="M-12 1.2 C-12.2 -4 -5.8 -6.9 .4 -6.8 C6.8 -6.7 12.2 -3.8 12 1.4 C11.8 5.4 7.6 6.5 0 6.5 C-7.6 6.5 -11.8 5.2 -12 1.2Z" fill="none" stroke="#ececea" stroke-width=".8" stroke-dasharray="1.5 1"/>
    <path d="M-7.6 -3.6 C-5.6 -2.6 -4.8 -.6 -4.8 1.6 M-1.2 -4.8 C.8 -3.8 1.6 -1.6 1.6 .8 M5.2 -4.2 C7 -3.2 7.8 -1.4 7.8 .8" stroke="#3b3d3e" stroke-width="1.9" fill="none" stroke-linecap="round"/></g>` },
  larrysergey: { mask: [['ellipse', 56, 247, 125.5, 317], ['ellipse', 201, 18, 255, 64.6], ['rect', 201.5, 36, 256.5, 65]], clear: [[['any', [['ellipse', 203, 20, 253, 64], ['rect', 202, 36, 256, 64.6]]], null]],
    art: `<g filter="url(#sh)"><circle cx="90.6" cy="281.6" r="31.4" fill="url(#gold)"/></g><circle cx="90.6" cy="281.6" r="31" fill="none" stroke="#fff0bf" stroke-width=".8" opacity=".8"/><circle cx="90.6" cy="281.6" r="26.6" fill="#8d6525"/><radialGradient id="p" cx=".36" cy=".3" r=".9"><stop offset="0" stop-color="#fffdf4"/><stop offset=".7" stop-color="#f3ead2"/><stop offset="1" stop-color="#cdbf9d"/></radialGradient><circle cx="90.6" cy="281.8" r="25.8" fill="url(#p)"/>
    <g transform="translate(90.6 281.6)"><path d="${Array.from({ length: 24 }, (_, i) => { const a = i * Math.PI / 12, r = i % 6 ? 22.2 : 19.6; return `M${(Math.cos(a) * r).toFixed(2)} ${(Math.sin(a) * r).toFixed(2)} L${(Math.cos(a) * 24).toFixed(2)} ${(Math.sin(a) * 24).toFixed(2)}`; }).join('')}" stroke="#6d5a3a" stroke-width="1.1"/>
    <path d="M0 -15 L2.6 -2.6 L15 0 L2.6 2.6 L0 15 L-2.6 2.6 L-15 0 L-2.6 -2.6Z" fill="#d9c79b"/><g transform="rotate(38)" filter="url(#sh)"><path d="M0 -20.6 L5 0 H-5Z" fill="#d8392f"/><path d="M0 -20.6 V0 H-5Z" fill="#f0655a"/><path d="M0 20.6 L5 0 H-5Z" fill="#2b4a7d"/><path d="M0 20.6 V0 H-5Z" fill="#4a6ea8"/></g><circle r="3.1" fill="url(#gold)" stroke="#7a5518" stroke-width=".6"/></g>
    <path d="M69.5 272 A23.4 23.4 0 0 1 83 259.6" stroke="#fff" stroke-width="2.6" fill="none" stroke-linecap="round" opacity=".75"/>
    <g filter="url(#thread)"><path d="M231.6 23.4 A19.6 19.6 0 1 0 244.6 55.6 A16.2 16.2 0 1 1 231.6 23.4Z" fill="#f6dd8c" stroke="#c9a64a" stroke-width=".7"/><circle cx="213.6" cy="45" r="1.7" fill="#dcbc62"/><circle cx="219" cy="53.4" r="1.2" fill="#dcbc62"/><circle cx="214.2" cy="36.6" r="1.1" fill="#dcbc62"/></g>
    <g transform="translate(237.4 39.4) rotate(34) scale(.74)" filter="url(#thread)">${rocket('#f2f0ea', '#e0533f', '#f7a23b', '#5b5f66')}</g>` },
  bill: { mask: [['rect', 175.5, 281.5, 206, 313.5]], clear: [],
    art: `<g transform="translate(190.8 297.2)" filter="url(#gloss)"><path d="M-12.7 -13 H9.4 L12.9 -9.6 V13 H-12.7Z" fill="#26457f" stroke="url(#gold)" stroke-width="1.3" stroke-linejoin="round"/></g><g transform="translate(190.8 297.2)"><rect x="-7.2" y="-12.4" width="14" height="8.4" rx=".8" fill="url(#silver)"/><rect x="1.6" y="-11.2" width="3.2" height="5.8" fill="#26457f"/><rect x="-9.4" y="-.8" width="19" height="12.6" rx=".9" fill="#f5f3ec"/><path d="M-7.2 2.6 H7.4 M-7.2 5.6 H7.4 M-7.2 8.6 H3" stroke="#b9c3d2" stroke-width=".9"/><path d="M-9.4 -.8 H9.6 V1 H-9.4Z" fill="#d8473d"/></g>` },
  thiel: { mask: [['rect', 193, 271.5, 229.5, 311.5]], clear: [[['rect', 194.5, 273, 226.5, 309.5], null]],
    art: `<g transform="translate(210.8 291) rotate(7)"><g filter="url(#gloss)"><path fill-rule="evenodd" d="M-16.4 .4 C-10 -9.6 10 -9.6 16.4 .4 C10 9.8 -10 9.8 -16.4 .4Z M-11.4 .4 C-6.6 5.8 6.6 5.8 11.4 .4 C6.6 -5.6 -6.6 -5.6 -11.4 .4Z" fill="url(#silver)"/></g><g filter="url(#gloss)"><circle cy=".2" r="4.9" fill="url(#silver)"/></g><circle cy=".2" r="2.5" fill="#16181d"/><circle cx="-1" cy="-.9" r=".8" fill="#fff"/></g>` },
  holmes: { mask: [['rect', 116, 287, 208.5, 310]], clear: [[['rect', 119, 289.4, 205.6, 305.6], null]],
    art: `<linearGradient id="p" x1="0" y1="0" x2="1" y2=".28"><stop offset="0" stop-color="#fff" stop-opacity=".0"/><stop offset=".16" stop-color="#fff" stop-opacity=".75"/><stop offset=".26" stop-color="#fff" stop-opacity="0"/><stop offset=".7" stop-color="#fff" stop-opacity="0"/><stop offset=".78" stop-color="#fff" stop-opacity=".6"/><stop offset=".86" stop-color="#fff" stop-opacity="0"/></linearGradient><rect x="117.4" y="288" width="89.6" height="20.4" rx="2" fill="url(#p)"/><linearGradient id="q" x1="0" y1="0" x2=".5" y2="1"><stop offset="0" stop-color="#8ff0dc"/><stop offset=".5" stop-color="#25b79b"/><stop offset="1" stop-color="#0b6f60"/></linearGradient>
    <g filter="url(#gloss)"><path d="M162 288.8 C164.4 293 168.4 296 168.4 300.6 A6.4 6.4 0 0 1 155.6 300.6 C155.6 296 159.6 293 162 288.8Z" fill="url(#q)" stroke="#8b949c" stroke-width=".8"/></g><path d="M158.4 300.4 A3.7 3.7 0 0 0 160.4 304" stroke="#e9fffa" stroke-width="1.2" fill="none" stroke-linecap="round"/>` },
  ellison: { mask: [['rect', 112, 32, 205, 62.5], ['rect', 102, 287, 142, 300.5, -2]], clear: [[['rect', 114, 34, 203, 61], null], [['rect', 103, 288.6, 141, 299.4, -2], null]],
    art: `<g transform="translate(158 47.6) scale(1.08)" filter="url(#thread)"><path d="M-.6 -12.6 V6.4" stroke="#6b4a2b" stroke-width="1.5"/><path d="M1 -12.4 C7.4 -7.6 10 -1.6 10.2 4.4 H1Z" fill="#d7372f"/><path d="M-2 -9.6 C-5.8 -5.4 -8.4 -.8 -9.2 4.4 H-2Z" fill="#e9ebee" stroke="#9aa3ad" stroke-width=".7"/><path d="M-11.6 6.4 H12 C10.8 10.4 8.4 12 5 12 H-5.4 C-8.6 12 -10.8 10.2 -11.6 6.4Z" fill="#26406f"/></g>` },
  murdoch: { mask: [['rect', 123.5, 279, 197, 311.5]], clear: [[['rect', 124.5, 281, 195.5, 308.6], null]],
    art: `<g transform="translate(160.4 295.2) rotate(-2)" filter="url(#sh)"><path d="M-17 -11.6 H15 V11.8 H-17Z" fill="#d7d7d3"/><path d="M-15 -13 H17.4 V10.4 H-15Z" fill="#f4f3ee" stroke="#b5b4ae" stroke-width=".5"/><path d="M-12.4 -9.6 H14.8" stroke="#26272a" stroke-width="3"/><rect x="-12.4" y="-5.8" width="12" height="8.6" fill="#8e9094"/><path d="M-11.6 2 L-7.6 -2.4 L-5 .2 L-3 -1.6 L-1.2 2Z" fill="#dfe0e0"/><path d="M2.2 -5 H14.8 M2.2 -2.2 H14.8 M2.2 .6 H14.8 M-12.4 5.4 H14.8 M-12.4 8.1 H11" stroke="#8b8c8f" stroke-width="1.15"/><path d="M-15 -1.4 H17.4" stroke="#000" stroke-width=".6" opacity=".16"/></g>` },
};

const SRC = join(ROOT, 'assets/portraits'), OUT = join(ROOT, 'editions/store/files/assets/portraits'), TMP = mkdtempSync(join(tmpdir(), 'bk-portraits-'));
const N = 320, raw = f => execFileSync('magick', [f, '-depth', '8', 'rgba:-'], { maxBuffer: 1e9 });
const inside = ([t, a, b, c, d, rot = 0], x, y) => {
  if (t === 'any') return a.some(s => inside(s, x, y));
  const cx = (a + c) / 2, cy = (b + d) / 2, r = -rot * Math.PI / 180, ux = (x - cx) * Math.cos(r) - (y - cy) * Math.sin(r), uy = (x - cx) * Math.sin(r) + (y - cy) * Math.cos(r);
  return t === 'ellipse' ? (ux / ((c - a) / 2)) ** 2 + (uy / ((d - b) / 2)) ** 2 <= 1 : Math.abs(ux) <= (c - a) / 2 && Math.abs(uy) <= (d - b) / 2;
};
function clear(px, shape, off) {
  const cells = [], at = new Map();
  for (let y = 1; y < N; y++) for (let x = 1; x < N - 1; x++) if (inside(shape, x + 0.5, y + 0.5)) { at.set(y * N + x, cells.length); cells.push([x, y]); }
  for (let ch = 0; ch < 3; ch++) {
    const src = px.slice(), g = (x, y) => src[(y * N + x) * 4 + ch];
    const u = new Float64Array(cells.length).fill(128);
    for (let it = 0; it < 900; it++) for (let i = 0; i < cells.length; i++) {
      const [x, y] = cells[i]; let s = 0, n = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = x + dx, Y = y + dy; if (Y >= N) continue;
        const j = at.get(Y * N + X); let v = j === undefined ? g(X, Y) : u[j];
        if (off) v += g(x + off[0], y + off[1]) - g(X + off[0], Math.min(N - 1, Y + off[1]));
        s += v; n++;
      }
      u[i] += 1.85 * (s / n - u[i]);
    }
    cells.forEach(([x, y], i) => { px[(y * N + x) * 4 + ch] = Math.max(0, Math.min(255, Math.round(u[i]))); });
  }
}
const DEFS = `<defs>
<filter color-interpolation-filters="sRGB" id="sh" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur in="SourceAlpha" stdDeviation="1.1"/><feOffset dx="-.5" dy="1.3"/><feComponentTransfer><feFuncA type="linear" slope=".6"/></feComponentTransfer><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>
<filter color-interpolation-filters="sRGB" id="gloss" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur in="SourceAlpha" stdDeviation=".9" result="b"/><feSpecularLighting in="b" surfaceScale="1.8" specularConstant=".6" specularExponent="34" lighting-color="#fff" result="s"><feDistantLight azimuth="235" elevation="48"/></feSpecularLighting><feComposite in="s" in2="SourceAlpha" operator="in" result="s2"/>
 <feGaussianBlur in="SourceAlpha" stdDeviation="1.1"/><feOffset dx="-.4" dy="1.3"/><feComponentTransfer result="d"><feFuncA type="linear" slope=".6"/></feComponentTransfer><feMerge><feMergeNode in="d"/><feMergeNode in="SourceGraphic"/><feMergeNode in="s2"/></feMerge></filter>
<filter color-interpolation-filters="sRGB" id="thread" x="-30%" y="-30%" width="160%" height="160%"><feTurbulence type="fractalNoise" baseFrequency=".28 1.5" numOctaves="2" seed="4" result="n"/><feColorMatrix in="n" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  .75 .75 0 0 -.66" result="t"/><feComposite in="t" in2="SourceAlpha" operator="in" result="t2"/>
 <feGaussianBlur in="SourceAlpha" stdDeviation=".7" result="b"/><feSpecularLighting in="b" surfaceScale="1.1" specularConstant=".22" specularExponent="22" lighting-color="#fff" result="s"><feDistantLight azimuth="235" elevation="50"/></feSpecularLighting><feComposite in="s" in2="SourceAlpha" operator="in" result="s2"/>
 <feGaussianBlur in="SourceAlpha" stdDeviation=".8"/><feOffset dx="-.3" dy=".8"/><feComponentTransfer result="d"><feFuncA type="linear" slope=".55"/></feComponentTransfer><feMerge><feMergeNode in="d"/><feMergeNode in="SourceGraphic"/><feMergeNode in="t2"/><feMergeNode in="s2"/></feMerge></filter>
<linearGradient id="silver" x1="0" y1="0" x2=".5" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".45" stop-color="#cfd5dc"/><stop offset="1" stop-color="#8b939d"/></linearGradient>
<linearGradient id="gold" x1="0" y1="0" x2=".5" y2="1"><stop offset="0" stop-color="#ffe9a6"/><stop offset=".5" stop-color="#d9a63f"/><stop offset="1" stop-color="#8f6420"/></linearGradient>
</defs>`;
mkdirSync(OUT, { recursive: true });
let failed = false;
const only = process.argv.slice(2);
for (const [id, e] of Object.entries(ART)) {
  if (only.length && !only.includes(id)) continue;
  const before = raw(`${SRC}/${id}.webp`), px = Buffer.from(before);
  for (const [shape, off] of e.clear ?? []) clear(px, shape, off);
  writeFileSync(join(TMP, `${id}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320" width="2560" height="2560">${DEFS}${e.art ?? ''}</svg>`);
  execFileSync('rsvg-convert', [join(TMP, `${id}.svg`), '-o', join(TMP, `${id}.png`)]);
  const art = execFileSync('magick', [join(TMP, `${id}.png`), '-filter', 'Box', '-resize', '320x320!', '-gaussian-blur', '0x0.32', '-depth', '8', 'rgba:-'], { maxBuffer: 1e9 });
  let changed = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = (y * N + x) * 4, a = art[i + 3] / 255, ok = e.mask.some(m => inside(m, x + 0.5, y + 0.5));
    for (let c = 0; c < 3; c++) px[i + c] = ok ? Math.round(px[i + c] * (1 - a) + art[i + c] * a) : before[i + c];
  }
  writeFileSync(join(TMP, `${id}.rgba`), px);
  execFileSync('magick', ['-size', '320x320', '-depth', '8', 'rgba:' + join(TMP, `${id}.rgba`), '-alpha', 'off', '-define', 'webp:lossless=true', '-define', 'webp:method=6', join(OUT, `${id}.webp`)]);
  // proof: read the finished file back and compare
  const after = raw(join(OUT, `${id}.webp`)); let stray = 0, top = N;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = (y * N + x) * 4; if (after[i] !== before[i] || after[i + 1] !== before[i + 1] || after[i + 2] !== before[i + 2]) { changed++; top = Math.min(top, y); if (!e.mask.some(m => inside(m, x + 0.5, y + 0.5))) stray++; } }
  console.log(`${id}: ${changed} of ${N * N} pixels differ (${(changed / N / N * 100).toFixed(1)}%), first changed row ${top}, changed outside the emblem area: ${stray}`);
  failed ||= stray > 0;
}
rmSync(TMP, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
