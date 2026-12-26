#!/usr/bin/env node
// Multilingual live-call verification harness for Whitsun on macOS.
// Plays spoken prompts via macOS 'say' (using matching local voices when available) and prints
// a step-by-step verification checklist covering Technical Interview + General Call modes,
// multilingual speech (SV, FI, DE, PL, EN), meeting chat, user-side mic tailoring, and live mic switching.

import { execFileSync, spawnSync } from 'node:child_process';
import os from 'node:os';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const modeIdx = args.indexOf('--mode');
const mode = modeIdx !== -1 && args[modeIdx + 1] ? args[modeIdx + 1] : 'all';
const pauseMs = 6500;

if (!['technical', 'general', 'all'].includes(mode)) {
    console.error('Usage: node scripts/live-call-multilingual-test.mjs [--mode technical|general|all] [--dry-run]');
    process.exit(1);
}

function getInstalledVoices() {
    if (os.platform() !== 'darwin') return [];
    try {
        const out = execFileSync('say', ['-v', '?'], { encoding: 'utf8' });
        return out
            .split('\n')
            .map(line => {
                const m = line.match(/^(.+?)\s+([a-z]{2}_[A-Z]{2})\s+#/);
                return m ? { name: m[1].trim(), locale: m[2] } : null;
            })
            .filter(Boolean);
    } catch {
        return [];
    }
}

const voices = getInstalledVoices();
function pickVoice(localePrefix) {
    const match = voices.find(v => v.locale.toLowerCase().startsWith(localePrefix.toLowerCase()));
    return match ? match.name : null;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function speak(step) {
    const voice = pickVoice(step.locale);
    console.log(`\n[${step.id}] (${step.lang}${voice ? ` · voice: ${voice}` : ' · default voice'})`);
    console.log(`  Prompt:   "${step.text}"`);
    console.log(`  Expected: ${step.expect}`);
    if (dryRun) return;
    if (os.platform() !== 'darwin') {
        console.log('  (Skipping audio playback: macOS "say" is only available on darwin)');
        return;
    }
    const sayArgs = voice ? ['-v', voice, step.text] : [step.text];
    const r = spawnSync('say', sayArgs, { stdio: 'inherit' });
    if (r.status !== 0) console.warn(`  Warning: say exited with status ${r.status}`);
    await sleep(step.waitMs ?? pauseMs);
}

const TECHNICAL_STEPS = [
    {
        id: 'TECH-1',
        lang: 'English (greeting / silence check)',
        locale: 'en_',
        text: 'Hi Hasse, can you hear me okay?',
        expect: 'Status shows Skipped ([NO_RESPONSE]); no answer card generated.',
        waitMs: 4000,
    },
    {
        id: 'TECH-2',
        lang: 'English (technical Q&A)',
        locale: 'en_',
        text: 'Why would you combine keyword search and vector search in a production ranking system?',
        expect: 'Structured 3-section answer (bold headline, <= 3 bullets, Example) in European/Nordic English.',
    },
    {
        id: 'TECH-3',
        lang: 'User mic tailoring check (speak into your mic now)',
        locale: 'en_',
        text: 'Great, and how would you evaluate offline relevance before shipping that hybrid ranker?',
        expect: 'Before this turn, mention NDCG@10 aloud into your mic; verify Whitsun tailors its answer to build on what you said without repeating it.',
    },
];

const GENERAL_STEPS = [
    {
        id: 'GEN-SV',
        lang: 'Swedish',
        locale: 'sv_',
        text: 'Hur snabbt kan ni leverera ett första utkast och vad kostar uppstarten?',
        expect: 'Suggested answer in Swedish, grounded in the selected Source Folder.',
    },
    {
        id: 'GEN-FI',
        lang: 'Finnish',
        locale: 'fi_',
        text: 'Voitteko kertoa tarkemmin, miten tietoturva ja datan sijainti on ratkaistu?',
        expect: 'Suggested answer in Finnish, grounded in the selected Source Folder.',
    },
    {
        id: 'GEN-DE',
        lang: 'German',
        locale: 'de_',
        text: 'Welche Voraussetzungen brauchen wir auf unserer Seite, um nächste Woche zu starten?',
        expect: 'Suggested answer in German, grounded in the selected Source Folder.',
    },
    {
        id: 'GEN-PL',
        lang: 'Polish',
        locale: 'pl_',
        text: 'Jakie są główne korzyści w porównaniu ze standardowym wdrożeniem?',
        expect: 'Suggested answer in Polish, grounded in the selected Source Folder.',
    },
    {
        id: 'GEN-EN',
        lang: 'English',
        locale: 'en_',
        text: 'What are the next steps we should agree on before wrapping up this call?',
        expect: 'Suggested answer in plain European/Nordic English.',
    },
];

async function main() {
    console.log(`Whitsun Multilingual Live-Call Test Harness (mode=${mode}, dryRun=${dryRun})`);
    console.log('Pre-checks:');
    console.log('  1. Open Whitsun on macOS with Audio Mode = "Both Speaker and Microphone" and Microphone = "System Default (auto-switch)".');
    console.log('  2. Select a Source Folder with test reference files in Preparatory Materials.');
    console.log('  3. For meeting chat verification, open a Google Meet / Teams chat window and paste:');
    console.log('       - Swedish: "Kan ni skicka ett prisförslag innan fredag?"');
    console.log('       - Finnish: "Onko teillä tukea suomen kielelle?"');
    console.log(
        '  4. For automatic live mic switching: while listening, switch macOS Sound Input (e.g. MacBook Mic <-> AirPods) and speak a sentence; verify [User] transcript continues without restarting listening.'
    );

    if (mode === 'technical' || mode === 'all') {
        console.log('\n=== Phase 1: Technical Interview Mode (discussant) ===');
        for (const step of TECHNICAL_STEPS) await speak(step);
    }

    if (mode === 'general' || mode === 'all') {
        console.log('\n=== Phase 2: General Call Mode (general_call, Multilingual) ===');
        for (const step of GENERAL_STEPS) await speak(step);
    }

    console.log('\nDone. Inspect Whitsun UI and ~/Library/Application Support/discussant-config/logs/ for latency and transcript records.');
}

main().catch(err => {
    console.error(err);
    process.exit(1);
});
