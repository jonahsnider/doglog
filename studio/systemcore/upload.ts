// oxlint-disable no-await-in-loop -- One transfer and one part at a time on the robot.
import { createHash } from 'node:crypto';
import { uptime } from 'node:os';
import type { DatabaseSync } from 'node:sqlite';
import {
	S3Client,
	ListObjectsV2Command,
	CreateMultipartUploadCommand,
	CompleteMultipartUploadCommand,
	UploadPartCommand,
	PutObjectCommand,
	NoSuchUpload,
	AbortMultipartUploadCommand,
	S3ServiceException,
} from '@aws-sdk/client-s3';
import * as z from 'zod';
import { parseLogName } from '@doglog/logs/names';
import { groupRecordings } from '@doglog/logs/groups';
import { joinPath, type StorageConnection, type S3Connection } from '@/storage/connection';
import type { RobotFile } from '@/systemcore/api';
import { listLogs, type Roots } from './logs';
import { connectSftp } from './sftp';
import { partSize, readPart, withLog, type Source, type Destination } from './upload-source';

const progress = z.object({ id: z.string(), parts: z.array(z.string()) });

export function finishedLogs(files: RobotFile[], boot: number) {
	const dated = files
		.flatMap((file) => {
			const log = parseLogName(file.name);
			return log ? [{ file, date: log.date.getTime() }] : [];
		})
		.toSorted((a, b) => b.date - a.date || b.file.size - a.file.size);
	const runs = groupRecordings(dated.map(({ file }) => file.name));
	const latest = dated[0] && runs.get(dated[0].file.name);
	const seen = new Set<string>();
	return dated.flatMap(({ file }) => {
		const run = runs.get(file.name);
		if (run === undefined || seen.has(file.name)) {
			return [];
		}
		seen.add(file.name);
		if (file.recent || file.size === 0 || (run.key === latest?.key && file.modified >= boot)) {
			return [];
		}
		if (
			run.folder.split('/').some((segment) => !segment || segment === '.' || segment === '..' || segment.includes('\\'))
		) {
			return [];
		}
		return [{ file, path: `${run.folder}/${file.name}` }];
	});
}

function s3(connection: S3Connection, db: DatabaseSync, signal: AbortSignal) {
	const { endpoint, region, bucket: Bucket, accessKeyId, secretAccessKey } = connection;
	const client = new S3Client({
		endpoint,
		region,
		forcePathStyle: true,
		credentials: { accessKeyId, secretAccessKey },
		requestChecksumCalculation: 'WHEN_REQUIRED',
		responseChecksumValidation: 'WHEN_REQUIRED',
	});
	const root = joinPath(connection.root);
	const Prefix = root ? `${root}/` : '';
	const options = { abortSignal: signal };
	async function list(remember: (entry: Destination) => void) {
		let ContinuationToken: string | undefined;
		do {
			const page = await client.send(new ListObjectsV2Command({ Bucket, Prefix, ContinuationToken }), options);
			for (const item of page.Contents ?? []) {
				if (item.Key?.startsWith(Prefix) === true && item.Size !== undefined) {
					remember({ path: item.Key.slice(Prefix.length), size: item.Size, etag: item.ETag });
				}
			}
			ContinuationToken = page.NextContinuationToken;
		} while (ContinuationToken !== undefined);
	}
	async function put(source: Source, existing?: Destination) {
		const object = { Bucket, Key: Prefix + source.path };
		// Other compatible providers can reject conditional PUTs or multipart completion.
		const conditional = connection.provider === 'aws';
		const condition = conditional
			? existing?.etag === undefined
				? { IfNoneMatch: '*' }
				: { IfMatch: existing.etag }
			: {};
		async function alreadyStored() {
			if (conditional) {
				return false;
			}
			const page = await client.send(new ListObjectsV2Command({ Bucket, Prefix: object.Key, MaxKeys: 1 }), options);
			const item = page.Contents?.[0];
			return item?.Key === object.Key && (item.Size ?? -1) >= source.file.size;
		}
		if (source.file.size <= partSize) {
			const Body = await readPart(source, 0);
			await source.verify();
			if (await alreadyStored()) {
				return;
			}
			await client.send(new PutObjectCommand({ ...object, ...condition, Body }), options);
			source.uploaded();
			return;
		}
		const saved = db.prepare('SELECT data FROM parts WHERE id=?').get(source.id)?.['data'];
		const state =
			typeof saved === 'string'
				? progress.parse(JSON.parse(saved))
				: {
						id: (await client.send(new CreateMultipartUploadCommand(object), options)).UploadId,
						parts: [] as string[],
					};
		if (state.id === undefined) {
			throw new Error('Missing multipart upload ID');
		}
		const save = () => db.prepare('INSERT OR REPLACE INTO parts VALUES (?,?)').run(source.id, JSON.stringify(state));
		save();
		const upload = { ...object, UploadId: state.id };
		try {
			while (state.parts.length * partSize < source.file.size) {
				const Body = await readPart(source, state.parts.length * partSize);
				const { ETag } = await client.send(
					new UploadPartCommand({ ...upload, PartNumber: state.parts.length + 1, Body }),
					options,
				);
				if (ETag === undefined) {
					throw new Error('Missing part ETag');
				}
				state.parts.push(ETag);
				save();
			}
			await source.verify();
			if (await alreadyStored()) {
				await client.send(new AbortMultipartUploadCommand(upload), options);
				return;
			}
			await client.send(
				new CompleteMultipartUploadCommand({
					...upload,
					...condition,
					MultipartUpload: { Parts: state.parts.map((ETag, i) => ({ ETag, PartNumber: i + 1 })) },
				}),
				options,
			);
			source.uploaded();
		} catch (error) {
			if (error instanceof NoSuchUpload) {
				db.prepare('DELETE FROM parts WHERE id=?').run(source.id);
			}
			throw error;
		}
	}
	return { list, put, close: () => client.destroy() };
}

function reportFileError(error: unknown, name: string) {
	const status = error instanceof S3ServiceException ? error.$metadata.httpStatusCode : undefined;
	const code = error instanceof Error && 'code' in error ? error.code : undefined;
	if (
		status === 401 ||
		status === 403 ||
		(status ?? 0) >= 500 ||
		['ENETUNREACH', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'ENOTFOUND'].some((value) => value === code)
	) {
		throw error;
	}
	const reason = status === undefined ? 'transfer failed' : `HTTP ${status}`;
	process.emitWarning(`Could not upload ${name} (${reason})`);
}

export async function uploadFinished(
	roots: Roots,
	connection: StorageConnection,
	db: DatabaseSync,
	link: string,
	signal: AbortSignal,
	uploaded: () => void = () => {},
) {
	signal.throwIfAborted();
	if (connection.restriction === 'read-only') {
		return;
	}
	db.exec(
		'CREATE TABLE IF NOT EXISTS completed(id TEXT PRIMARY KEY); CREATE TABLE IF NOT EXISTS parts(id TEXT PRIMARY KEY,data TEXT)',
	);
	const destination =
		connection.kind === 's3'
			? [connection.endpoint, connection.bucket]
			: [connection.host, connection.port, connection.username];
	const completed = db.prepare('SELECT id FROM completed WHERE id=?');
	const logs = finishedLogs(listLogs(roots).files, Date.now() - uptime() * 1000)
		.map((log) => {
			const id = createHash('sha256')
				.update(JSON.stringify([link, destination, connection.root, log.file.name, log.file.revision]))
				.digest('hex');
			return { file: log.file, path: log.path, id };
		})
		.filter((log) => !completed.get(log.id));
	if (logs.length === 0) {
		return;
	}
	const storage = connection.kind === 's3' ? s3(connection, db, signal) : await connectSftp(connection, signal);
	try {
		const stored = new Map<string, Destination>();
		const wanted = new Set(logs.map((log) => log.file.name));
		await storage.list((entry) => {
			const segments = entry.path.split('/');
			if (segments.some((part) => part === '..' || part === '.' || part === '')) {
				return;
			}
			const name = segments.at(-1)!;
			if (wanted.has(name) && entry.size > (stored.get(name)?.size ?? -1)) {
				stored.set(name, entry);
			}
		});
		let failed = false;
		for (const { file, id, path } of logs) {
			signal.throwIfAborted();
			const existing = stored.get(file.name);
			const target = existing?.path ?? path;
			const partId = createHash('sha256')
				.update(id + target)
				.digest('hex');
			if (!existing || existing.size < file.size) {
				try {
					// react-doctor-disable-next-line react-doctor/async-await-in-loop -- Limit robot memory and bandwidth to one open log at a time.
					await withLog(roots, file, signal, (handle, verify) =>
						storage.put({ file, handle, path: target, id: partId, signal, verify, uploaded }, existing),
					);
				} catch (error) {
					signal.throwIfAborted();
					reportFileError(error, file.name);
					failed = true;
					continue;
				}
			}
			db.prepare('INSERT OR IGNORE INTO completed VALUES (?)').run(id);
			db.prepare('DELETE FROM parts WHERE id=?').run(partId);
		}
		if (failed) {
			throw new Error('Some logs are waiting for another attempt');
		}
	} finally {
		storage.close();
	}
}
