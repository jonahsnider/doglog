import { execFileSync } from 'node:child_process';
import { closeSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { arch, cpus, release, type } from 'node:os';
import { basename, extname, join } from 'node:path';

const apps = {
	studio: { bundleID: 'studio.doglog', displayName: /^DogLog Studio$/u, appData: undefined },
	// The Electron installer adds the version to the display name
	advantagescope: {
		bundleID: 'org.littletonrobotics.advantagescope',
		displayName: /^AdvantageScope(?: \d|$)/u,
		appData: 'AdvantageScope',
	},
};

function readStart(file: string, length: number) {
	const fd = openSync(file, 'r');
	try {
		const bytes = Buffer.alloc(length);
		return bytes.subarray(0, readSync(fd, bytes, 0, length, 0));
	} finally {
		closeSync(fd);
	}
}

/** Read `ProductVersion` from an installer's version resource, which NSIS stores near the start of its stub */
function readProductVersion(file: string) {
	const bytes = readStart(file, 4 * 1024 * 1024);
	const key = Buffer.from('ProductVersion\0', 'utf16le');
	const start = bytes.indexOf(key);
	if (start === -1) return undefined;
	// The value starts at the next 32-bit boundary and ends with a UTF-16 null
	let end = start + key.length;
	end += (4 - (end % 4)) % 4;
	const value = end;
	while (end + 1 < bytes.length && (bytes[end] !== 0 || bytes[end + 1] !== 0)) end += 2;
	return bytes.toString('utf16le', value, end) || undefined;
}

/** CPU architecture from a Windows executable's PE header */
function readExecutableArch(file: string) {
	const bytes = readStart(file, 4096);
	const pe = bytes.length >= 0x40 ? bytes.readUInt32LE(0x3c) : 0;
	if (pe + 6 > bytes.length || bytes.toString('latin1', pe, pe + 4) !== 'PE\0\0') {
		throw new Error(`Not a Windows executable: ${file}`);
	}
	const machine = bytes.readUInt16LE(pe + 4);
	return (
		({ 0x8664: 'x64', 0xaa64: 'arm64', 0x14c: 'x86' } as Record<number, string>)[machine] ?? `0x${machine.toString(16)}`
	);
}

function fileBytes(dir: string) {
	let total = 0;
	for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
		if (entry.isFile()) total += statSync(join(entry.parentPath, entry.name)).size;
	}
	return total;
}

type UninstallEntry = {
	DisplayName?: unknown;
	DisplayVersion?: unknown;
	InstallLocation?: unknown;
	DisplayIcon?: unknown;
};

function findInstall(displayName: RegExp) {
	const script = `ConvertTo-Json -Compress -InputObject @(Get-ItemProperty -ErrorAction SilentlyContinue ${[
		'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
		'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
		'HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
	]
		.map((key) => `'${key}'`)
		.join(', ')} | Select-Object DisplayName, DisplayVersion, InstallLocation, DisplayIcon)`;
	const entries = JSON.parse(
		execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
			encoding: 'utf8',
			timeout: 45_000,
		}),
	) as UninstallEntry[];
	const matches = entries.filter(({ DisplayName }) => typeof DisplayName === 'string' && displayName.test(DisplayName));
	const [entry] = matches;
	if (matches.length !== 1 || !entry) {
		throw new Error(`Expected one installed app named like ${displayName}, found ${matches.length}.`);
	}
	// Installers may quote these paths, and the icon path can end with an icon index
	const path = (value: unknown) =>
		typeof value === 'string' ? value.replaceAll('"', '').replace(/,\d+$/u, '').trim() || undefined : undefined;
	const dir = path(entry.InstallLocation);
	const executable = path(entry.DisplayIcon);
	if (!dir || typeof entry.DisplayVersion !== 'string' || !executable || extname(executable).toLowerCase() !== '.exe') {
		throw new Error(`The uninstall entry for ${String(entry.DisplayName)} is missing its folder, version, or app.`);
	}
	return { dir, version: entry.DisplayVersion, executable };
}

/**
 * Installer size on any OS, plus install folder size on Windows. Windows reports file sizes rather than allocated
 * space, since Node can't read NTFS allocation.
 */
export function measureWindowsAppSize(app: keyof typeof apps, installer?: string) {
	const { bundleID, displayName, appData } = apps[app];
	let installerBytes: number | undefined;
	let version: string | undefined;
	if (installer !== undefined) {
		if (extname(installer).toLowerCase() !== '.exe') throw new Error(`Expected an .exe installer: ${installer}`);
		const file = statSync(installer);
		if (!file.isFile() || file.size === 0) throw new Error(`Expected a nonempty installer file: ${installer}`);
		installerBytes = file.size;
		version = readProductVersion(installer);
	}
	let installedBytes: number | undefined;
	let applicationSupportBytes: number | undefined;
	let bundleArch: string | undefined;
	let path = installer;
	if (process.platform === 'win32') {
		const install = findInstall(displayName);
		if (version !== undefined && version !== install.version) {
			throw new Error(`${basename(installer!)} is version ${version}, but ${install.version} is installed.`);
		}
		version = install.version;
		path = install.dir;
		installedBytes = fileBytes(install.dir);
		bundleArch = readExecutableArch(install.executable);
		const roaming = process.env['APPDATA'];
		if (appData && roaming && statSync(join(roaming, appData), { throwIfNoEntry: false })) {
			applicationSupportBytes = fileBytes(join(roaming, appData));
		}
	}
	if (path === undefined) throw new Error('Pass the installer to measure outside Windows.');
	if (version === undefined) throw new Error(`Could not read the installer version: ${path}`);
	return {
		benchmark: 'size:windows',
		run: 1,
		timestamp: new Date().toISOString(),
		os: `${type()} ${release()}`,
		arch: arch(),
		cpu: cpus()[0]?.model,
		app: path,
		bundleID,
		version,
		bundleArch,
		installedBytes,
		applicationSupportBytes,
		installer: installer === undefined ? undefined : basename(installer),
		installerBytes,
	};
}
