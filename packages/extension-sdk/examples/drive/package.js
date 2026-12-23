import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { zipSync } from 'fflate';

const files = {};
for (const file of readdirSync('dist', { recursive: true, withFileTypes: true })) {
	if (file.isFile()) {
		const path = file.parentPath + '/' + file.name;
		files[path.slice('dist/'.length).replaceAll('\\', '/')] = readFileSync(path);
	}
}
writeFileSync('drive.doglogx', zipSync(files));
