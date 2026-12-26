'use strict';

const fs = require('node:fs');
const path = require('node:path');

const projectDir = path.resolve(__dirname, '..');
const sourceFile = path.join(projectDir, 'Source Code', 'Highway_Rider.html');
const outputDir = path.join(projectDir, 'dist');
const backendUrl = (process.env.BACKEND_URL || 'http://localhost:3000').replace(/\/+$/, '');

if (!/^https?:\/\//i.test(backendUrl)) {
    throw new Error('BACKEND_URL must be an absolute http:// or https:// URL.');
}

let html = fs.readFileSync(sourceFile, 'utf8');
const inlineScriptPattern = /    <script>\r?\n/;
if (!inlineScriptPattern.test(html)) {
    throw new Error(`Could not find the inline game script in ${sourceFile}`);
}

html = html.replace(
    inlineScriptPattern,
    '    <script src="./config.js"></script>\n    <script>\n'
);

fs.mkdirSync(outputDir, { recursive: true });
fs.writeFileSync(path.join(outputDir, 'index.html'), html);
fs.writeFileSync(
    path.join(outputDir, 'config.js'),
    `window.HIGHWAY_RIDER_API_BASE = ${JSON.stringify(backendUrl)};\n`
);

console.log(`Built static game in ${outputDir} with API ${backendUrl}`);
