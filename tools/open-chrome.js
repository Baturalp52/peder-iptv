#!/usr/bin/env node
/*
 * Opens Google Chrome for testing the app, with the browser's audio-track feature switched on.
 * Normal Chrome hides the audio tracks inside MP4 / MKV files from web pages (the TV does not), so without this
 * the "Audio & subtitles" button never shows for such movies on the computer.
 * Subtitles INSIDE MP4 / MKV files are never shown to web pages by Chrome; only the TV can show those.
 *
 *   npm run chrome            (the dev server must be running: npm start)
 */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const url = 'http://localhost:' + (process.env.PORT || 8765) + '/';
const candidates = {
  darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'],
  linux: ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'],
  win32: [
    path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Google\\Chrome\\Application\\chrome.exe'),
    path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Google\\Chrome\\Application\\chrome.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe')
  ]
}[process.platform] || [];
const chrome = candidates.find((p) => { try { return fs.existsSync(p); } catch (e) { return false; } });
if (!chrome) {
  console.log('Google Chrome was not found. Start it yourself with:  --enable-blink-features=AudioVideoTracks ' + url);
  process.exit(1);
}
// A separate profile, so this works even while your normal Chrome is open (and does not touch it).
const profile = path.join(os.tmpdir(), 'peder-iptv-chrome');
spawn(chrome, ['--user-data-dir=' + profile, '--no-first-run', '--enable-blink-features=AudioVideoTracks',
  '--autoplay-policy=no-user-gesture-required', url], { detached: true, stdio: 'ignore' }).unref();
console.log('Opened Chrome (audio tracks on) at ' + url);
