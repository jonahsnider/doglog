import { serveSharing } from './sharing';
import { openLocalNt } from '@/nt/local';
import { connectPeer } from './peer';
import { openStorage } from './storage';
import { servicePort } from '@/systemcore/api';
import { watchRobotEnabled } from '@/sync/robot-enabled';
import { createStudioServer } from './server';

const port = Number(process.env['SYSTEMCORE_NT_PORT'] ?? 5810);
const roots = new Map([
	['Internal', process.env['SYSTEMCORE_LOGS'] ?? '/home/systemcore/logs'],
	['USB', process.env['SYSTEMCORE_USB'] ?? '/U/logs'],
]);
if (process.env['SYSTEMCORE_USB'] === undefined) {
	roots.set('USB 2', '/u/logs');
}
const database = process.argv[2] ?? 'studio.sqlite';
const statusPath = process.env['SYSTEMCORE_STATUS'] ?? `${database}.status`;
if (process.env['SYSTEMCORE_CLOUD'] === '1') {
	void import('./automation').then(({ automate }) => automate(port, roots, database, statusPath));
} else {
	const storage = openStorage(database);
	const connect = () => {
		const nt = openLocalNt('127.0.0.1', port);
		const close = connectPeer(nt, storage, () => {
			close();
			setTimeout(connect, 5000);
		});
	};
	connect();

	const watcher = watchRobotEnabled(openLocalNt('127.0.0.1', port), () => {});
	const server = createStudioServer(
		process.env['SYSTEMCORE_WEB'] ?? 'build/systemcore-web',
		roots,
		watcher.pausedFor,
		statusPath,
	);
	serveSharing(server, storage);
	server.listen(Number(process.env['SYSTEMCORE_PORT'] ?? servicePort), process.env['SYSTEMCORE_BIND'] ?? '127.0.0.1');
}
