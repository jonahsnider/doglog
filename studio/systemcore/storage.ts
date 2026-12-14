import { EventEmitter } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { readSharing } from '@doglog/dashboards/dashboards/doc';
import { LoroDoc } from 'loro-crdt';

/** Only the service writes this database. Keep previous robot and link lifetimes isolated. */
export function openStorage(path: string) {
	// oxlint-disable-next-line unicorn/prefer-event-target -- Typed tuples carry the snapshot and its scope.
	const events = new EventEmitter<{
		change: [scope: string, id: string, bytes: Uint8Array];
		identity: [];
		presence: [name: string, value: string | null, source: 'nt' | 'web'];
	}>();
	events.setMaxListeners(0);
	const db = new DatabaseSync(path);
	db.exec(`
		CREATE TABLE IF NOT EXISTS snapshots (
			scope TEXT NOT NULL, id TEXT NOT NULL, bytes BLOB NOT NULL,
			PRIMARY KEY (scope, id)
		);
		CREATE TABLE IF NOT EXISTS active (
			singleton INTEGER PRIMARY KEY CHECK (singleton = 1), robot TEXT NOT NULL, link TEXT
		);
	`);
	const select = db.prepare('SELECT id, bytes FROM snapshots WHERE scope = ?');
	const get = db.prepare('SELECT bytes FROM snapshots WHERE scope = ? AND id = ?');
	const put = db.prepare('INSERT OR REPLACE INTO snapshots VALUES (?, ?, ?)');
	const identify = db.prepare(`
		INSERT INTO active VALUES (1, ?, NULL)
		ON CONFLICT(singleton) DO UPDATE SET robot = excluded.robot, link = NULL WHERE active.robot != excluded.robot
	`);
	const link = db.prepare('UPDATE active SET link = ? WHERE robot = ? AND link IS NOT ?');
	return {
		events,
		current() {
			const row = db.prepare('SELECT robot, link FROM active').get();
			return {
				robot: typeof row?.['robot'] === 'string' ? row['robot'] : null,
				link: typeof row?.['link'] === 'string' ? row['link'] : null,
			};
		},
		close: () => db.close(),
		identify(robot: string) {
			if (identify.run(robot).changes !== 0) {
				events.emit('identity');
			}
		},
		setLink(robot: string, value: string) {
			if (link.run(value, robot, value).changes !== 0) {
				events.emit('identity');
			}
		},
		load(scope: string) {
			const docs = new Map<string, Uint8Array>();
			for (const row of select.iterate(scope)) {
				if (typeof row['id'] === 'string' && row['bytes'] instanceof Uint8Array) {
					docs.set(row['id'], row['bytes']);
				}
			}
			return docs;
		},
		merge(scope: string, id: string, bytes: Uint8Array) {
			const doc = new LoroDoc();
			try {
				doc.import(bytes);
				const incoming = readSharing(doc).scope;
				if (
					id !== 'sidebar' &&
					!(scope.startsWith('guest:') ? incoming?.startsWith('cloud:') === true : incoming === scope)
				) {
					return undefined;
				}
				const row = get.get(scope, id);
				const saved = row?.['bytes'];
				if (saved instanceof Uint8Array) {
					const previous = new LoroDoc();
					try {
						previous.import(saved);
						if (id !== 'sidebar' && readSharing(previous).scope !== incoming) {
							return undefined;
						}
						const comparison = previous.oplogVersion().compare(doc.oplogVersion());
						if (comparison === 0 || comparison === 1) {
							return undefined;
						}
						doc.import(saved);
					} finally {
						previous.free();
					}
				}
				const snapshot = doc.export({ mode: 'snapshot' });
				put.run(scope, id, snapshot);
				events.emit('change', scope, id, snapshot);
				return snapshot;
			} finally {
				doc.free();
			}
		},
	};
}

export type Storage = ReturnType<typeof openStorage>;
