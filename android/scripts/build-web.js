#!/usr/bin/env node
/*
 * Builds android/www from the shared webOS app in ../app (the same code runs on both),
 * adds the Android glue (web/android.js), and loads it before the app's own scripts.
 * Run by `npm run sync` / `npm run build`; never edit www/ by hand.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, '..', 'app');
const OUT = path.join(ROOT, 'www');
const SKIP = new Set(['appinfo.json']); // webOS-only

fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(SRC, OUT, { recursive: true, filter: (p) => !SKIP.has(path.basename(p)) });
fs.copyFileSync(path.join(ROOT, 'web', 'android.js'), path.join(OUT, 'android.js'));

const indexPath = path.join(OUT, 'index.html');
let html = fs.readFileSync(indexPath, 'utf8');
const marker = '<script src="js/util.js"></script>';
if (html.indexOf(marker) < 0) throw new Error('index.html: could not find ' + marker);
html = html.replace(marker, '<script src="android.js"></script>\n  ' + marker);
// The TV page is 1920x1080. On Android the app's fit() scales it to the screen, as in a desktop browser,
// so the page must not ask for a 1920 px wide viewport.
const vp = /<meta name="viewport"[^>]*>/;
if (!vp.test(html)) throw new Error('index.html: no viewport meta tag');
html = html.replace(vp, '<meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no, viewport-fit=cover">');
fs.writeFileSync(indexPath, html);
console.log('www/ built from ../app');
