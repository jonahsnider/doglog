import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import twaManifest from '../android/twa-manifest.json' with { type: 'json' };

const { JAVA_HOME = '', ANDROID_HOME = '' } = process.env;
if (JAVA_HOME === '' || ANDROID_HOME === '') {
	throw new Error('Set JAVA_HOME to a JDK 17 or 21 installation and ANDROID_HOME to the Android SDK.');
}

const buildDirectory = path.join(import.meta.dirname, '../android/build');
await mkdir(buildDirectory, { recursive: true });
await writeFile(
	path.join(buildDirectory, 'bubblewrap-config.json'),
	JSON.stringify({ jdkPath: JAVA_HOME, androidSdkPath: ANDROID_HOME }),
);

execFileSync(
	'pnpm',
	[
		'dlx',
		'@bubblewrap/cli@1.28.1',
		'update',
		'--skipVersionUpgrade',
		'--manifest=../twa-manifest.json',
		'--config=bubblewrap-config.json',
	],
	{ cwd: buildDirectory, stdio: 'inherit' },
);

// Bubblewrap uses the rounded legacy icon here, but Play applies its own corner mask.
const storeIcon = await fetch(twaManifest.maskableIconUrl);
if (!storeIcon.ok) {
	throw new Error(`Could not download the Play listing icon: HTTP ${storeIcon.status}`);
}
await writeFile(path.join(buildDirectory, 'store_icon.png'), await storeIcon.bytes());
