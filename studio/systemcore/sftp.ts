// oxlint-disable no-await-in-loop -- Keep network and disk work sequential.
import { Client, type SFTPWrapper } from 'ssh2';

import { promisify } from 'node:util';
import { posix } from 'node:path';
import { joinPath, type SftpConnection } from '@/storage/connection';
import { readPart, type Source, type Destination } from './upload-source';
export async function connectSftp(connection: SftpConnection, signal: AbortSignal) {
	const client = new Client();
	const root = connection.root || '.';
	const close = () => {
		client.destroy();
	};
	signal.addEventListener('abort', close, { once: true });
	client.on('error', close);
	client.on('keyboard-interactive', (_name, _instructions, _language, prompts, finish) => {
		finish(prompts.map(() => connection.password ?? ''));
	});
	const sftp = await new Promise<SFTPWrapper>((resolve, reject) => {
		signal.throwIfAborted();
		client.once('error', reject);
		client.once('close', () => reject(new Error('SFTP connection closed')));
		client.once('ready', () => {
			client.sftp((error, channel) => {
				if (error) {
					reject(error);
				} else {
					resolve(channel);
				}
			});
		});
		client.connect({
			host: connection.host,
			port: connection.port,
			username: connection.username,
			password: connection.password,
			privateKey: connection.privateKey,
			passphrase: connection.password,
			tryKeyboard: connection.password !== undefined,
			readyTimeout: 10000,
			keepaliveInterval: 15000,
			keepaliveCountMax: 3,
		});
	}).catch((error: unknown) => {
		signal.removeEventListener('abort', close);
		close();
		throw error;
	});
	const readdir = promisify(sftp.readdir.bind(sftp));
	const lstat = promisify(sftp.lstat.bind(sftp));
	const metadata = promisify(sftp.stat.bind(sftp));
	const realpath = promisify(sftp.realpath.bind(sftp));
	const rename = promisify(sftp.rename.bind(sftp));
	async function stat(path: string, follow = false) {
		try {
			return await (follow ? metadata : lstat)(path);
		} catch (error) {
			if (error instanceof Error && 'code' in error && error.code === 2) {
				return undefined;
			}
			throw error;
		}
	}
	async function list(remember: (entry: Destination) => void) {
		if (!(await stat(root, true))) {
			return;
		}
		const dirs = [''];
		const seen = new Set<string>();
		while (dirs.length > 0) {
			signal.throwIfAborted();
			const dir = dirs.pop()!;
			const actual = await realpath(posix.join(root, dir));
			if (seen.has(actual)) {
				continue;
			}
			seen.add(actual);
			for (const entry of await readdir(actual)) {
				if (
					entry.filename === '.' ||
					entry.filename === '..' ||
					entry.filename.includes('/') ||
					entry.filename.endsWith('.doglog-upload')
				) {
					continue;
				}
				const path = joinPath(dir, entry.filename);
				// react-doctor-disable-next-line react-doctor/async-await-in-loop -- Bound the number of outstanding requests when traversing large folders.
				const attrs = entry.attrs.isSymbolicLink() ? await stat(posix.join(actual, entry.filename), true) : entry.attrs;
				if (!attrs) {
					continue;
				}
				if (attrs.isDirectory()) {
					dirs.push(path);
				}
				if (attrs.isFile()) {
					remember({ path, size: attrs.size });
				}
			}
		}
	}
	async function put(source: Source) {
		const path = posix.join(root, source.path);
		const dir = posix.dirname(path);
		const missing: string[] = [];
		let parent = dir;
		while (parent !== '.' && parent !== '/') {
			const info = await stat(parent, true);
			if (info) {
				if (!info.isDirectory()) {
					throw new Error('Invalid destination directory');
				}
				break;
			}
			missing.push(parent);
			parent = posix.dirname(parent);
		}
		for (const folder of missing.toReversed()) {
			try {
				// react-doctor-disable-next-line react-doctor/async-await-in-loop -- Each child directory requires its parent to exist.
				await promisify(sftp.mkdir.bind(sftp))(folder);
			} catch (error) {
				if ((await stat(folder, true))?.isDirectory() !== true) {
					throw error;
				}
			}
		}
		const temp = posix.join(dir, `.${source.id}.doglog-upload`);
		const partial = await stat(temp);
		if (partial && !partial.isFile()) {
			throw new Error('Invalid temporary file');
		}
		let offset = partial?.size ?? 0;
		while (offset < source.file.size) {
			const bytes = await readPart(source, offset);
			const flag = offset === 0 && !partial ? 'wx' : 'a';
			await new Promise<void>((resolve, reject) => {
				sftp.writeFile(temp, bytes, { flag }, (error) => (error ? reject(error) : resolve()));
			});
			offset += bytes.length;
		}
		await source.verify();
		if ((await lstat(temp)).size !== source.file.size) {
			throw new Error('Incomplete upload');
		}
		const current = await stat(path);
		signal.throwIfAborted();
		if (!current) {
			await rename(temp, path);
			source.uploaded();
		} else if (!current.isFile()) {
			throw new Error('Invalid log destination');
		} else if (current.size < source.file.size) {
			try {
				await promisify(sftp.ext_openssh_rename.bind(sftp))(temp, path);
			} catch (error) {
				if (
					!(error instanceof Error) ||
					!(error.message === 'Server does not support this extended request' || ('code' in error && error.code === 8))
				) {
					throw error;
				}
				// Keep the smaller copy recoverable until the replacement is in place.
				const backup = `${temp}.old.doglog-upload`;
				await rename(path, backup);
				try {
					await rename(temp, path);
				} catch (reason) {
					await rename(backup, path);
					throw reason;
				}
				await promisify(sftp.unlink.bind(sftp))(backup);
			}
			source.uploaded();
		}
	}
	return {
		list,
		put,
		close: () => {
			signal.removeEventListener('abort', close);
			close();
		},
	};
}
