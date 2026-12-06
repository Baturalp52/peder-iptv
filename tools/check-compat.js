#!/usr/bin/env node
/*
 * Quick safety check: the TV (webOS 5) runs Chromium 68, which does not understand
 * some newer JavaScript / CSS. This looks for the usual suspects and checks syntax.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const APP = path.join(__dirname, '..', 'app');
const JS_RULES = [
  [/\?\.[A-Za-z_$[(]/, 'optional chaining ?. (Chrome 80)'],
  [/\?\?/, 'nullish coalescing ?? (Chrome 80)'],
  [/\.flatMap\(|\.flat\(/, 'Array.flat / flatMap (Chrome 69)'],
  [/\.replaceAll\(/, 'String.replaceAll (Chrome 85)'],
  [/\.matchAll\(/, 'String.matchAll (Chrome 73)'],
  [/Object\.fromEntries/, 'Object.fromEntries (Chrome 73)'],
  [/Promise\.allSettled|Promise\.any/, 'Promise.allSettled / any (Chrome 76/85)'],
  [/globalThis/, 'globalThis (Chrome 71)'],
  [/\bimport\s*\(|^\s*import\s|^\s*export\s/m, 'ES modules / dynamic import']
];
const CSS_RULES = [
  [/(^|[;{\s])gap\s*:/, 'flexbox/grid `gap` (use grid-gap or margins; flex gap is Chrome 84)'],
  [/(^|[;{\s])inset\s*:/, '`inset` (Chrome 87)'],
  [/aspect-ratio\s*:/, '`aspect-ratio` (Chrome 88)'],
  [/:focus-visible|:is\(|:where\(|:has\(/, 'new selectors (Chrome 86+)'],
  [/backdrop-filter/, '`backdrop-filter` (slow / unsupported on old TVs)']
];

function walk(dir, ext, out) {
  fs.readdirSync(dir).forEach((f) => {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) walk(p, ext, out);
    else if (p.endsWith(ext)) out.push(p);
  });
  return out;
}

let problems = 0;
walk(APP, '.js', []).forEach((file) => {
  const src = fs.readFileSync(file, 'utf8');
  // strip strings & comments roughly before pattern checks
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
    .replace(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"/g, '""');
  JS_RULES.forEach(([re, msg]) => {
    if (msg && re.test(code)) { problems++; console.log(`✗ ${path.relative(APP, file)}: ${msg}`); }
  });
  if (/\bclass\s+\w+[^{]*\{[^}]*^\s+\w+\s*=/m.test(code)) { problems++; console.log(`✗ ${path.relative(APP, file)}: class fields (Chrome 72)`); }
  try { execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' }); } catch (e) {
    problems++; console.log(`✗ ${path.relative(APP, file)}: syntax error\n${e.stderr}`);
  }
});
walk(APP, '.css', []).forEach((file) => {
  const css = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  CSS_RULES.forEach(([re, msg]) => { if (re.test(css)) { problems++; console.log(`✗ ${path.relative(APP, file)}: ${msg}`); } });
});
try { JSON.parse(fs.readFileSync(path.join(APP, 'appinfo.json'), 'utf8')); } catch (e) { problems++; console.log('✗ appinfo.json is not valid JSON'); }

if (problems) { console.log(`\n${problems} problem(s) found.`); process.exit(1); }
console.log('✓ No compatibility problems found (webOS 5 / Chromium 68).');
