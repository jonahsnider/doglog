// Both native apps show the same details as the web's About dialog
import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import tauri from '../src-tauri/tauri.conf.json' with { type: 'json' };
import thanks from '../src/components/about-thanks.json' with { type: 'json' };

const { shortDescription: description, copyright } = tauri.bundle;
let commit: string | undefined;
try {
	commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
} catch {}
await writeFile(resolve(process.argv[2], 'about.json'), JSON.stringify({ description, copyright, commit, thanks }));
