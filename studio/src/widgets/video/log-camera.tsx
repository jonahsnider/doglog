import * as stylex from '@stylexjs/stylex';
import ClapperboardIcon from 'lucide-react/icons/clapperboard';
import { useEffect, useRef, useState } from 'react';
import { useSources, sourceData, sourceId, visibleSources } from '@/data/source-store';
import { useVisibleEntries } from '@/data/data-store';
import type { LogVideo } from '@/data/log-video';
import { lastAtOrBefore } from '@/data/samples';
import { useCursorTime } from '@/timeline/timeline';
import { WidgetEmpty } from '@/widgets/widget-empty';

const styles = stylex.create({ canvas: { width: '100%', height: '100%', objectFit: 'contain' } });

export function LogCamera({ camera }: { camera: string }) {
	const log = useVisibleEntries([camera]).find(({ map }) => map.get(camera)?.video);
	const source = visibleSources(useSources()).find((item) => sourceData(item) === log?.data);
	const video = log?.map.get(camera)?.video;
	if (!video || !source) {
		return (
			<WidgetEmpty
				icon={<ClapperboardIcon />}
				title="Camera unavailable"
				description={`No visible log has video from ${camera}.`}
			/>
		);
	}
	return <Player key={JSON.stringify([sourceId(source), camera])} video={video} offset={log.data.offset} />;
}

function Player({ video, offset }: { video: LogVideo; offset: number }) {
	const canvas = useRef<HTMLCanvasElement>(null);
	const [failed, setFailed] = useState(false);
	const time = useCursorTime();

	const seek = useRef<(target: number) => void>(undefined);
	useEffect(() => {
		const element = canvas.current;
		const context = element?.getContext('2d');
		if (!element || !context || video.frames.at(-1)?.key === -1 || typeof VideoDecoder === 'undefined') {
			setFailed(true);
			return undefined;
		}
		const player = createPlayer(video, element, context, () => setFailed(true));
		seek.current = player.seek;
		return () => {
			seek.current = undefined;
			player.close();
		};
	}, [video]);
	useEffect(() => {
		seek.current?.(time === undefined ? -1 : lastAtOrBefore(video.times, video.times.length, time - offset));
	}, [time, offset, video]);
	if (failed) {
		return (
			<WidgetEmpty
				icon={<ClapperboardIcon />}
				title="Can’t play this video"
				description="Check that the recording includes keyframes and your device supports the video format."
			/>
		);
	}
	return <canvas ref={canvas} {...stylex.props(styles.canvas)} />;
}

function createPlayer(
	video: LogVideo,
	element: HTMLCanvasElement,
	context: CanvasRenderingContext2D,
	onError: () => void,
) {
	context.clearRect(0, 0, element.width, element.height);
	let disposed = false;
	let target = -2;
	let sent = -1;
	let reading = false;
	let flushTimer: number | undefined;
	const fail = () => {
		if (!disposed) {
			delete element.dataset['capturePending'];
			onError();
		}
	};
	const decoder = new VideoDecoder({
		error: fail,
		output(frame) {
			if (frame.timestamp === video.times[target]) {
				clearTimeout(flushTimer);
				delete element.dataset['capturePending'];
			}
			if (frame.timestamp <= video.times[target]! && frame.timestamp >= video.times[video.frames[target]!.key]!) {
				if (element.width !== frame.displayWidth || element.height !== frame.displayHeight) {
					element.width = frame.displayWidth;
					element.height = frame.displayHeight;
				}
				context.drawImage(frame, 0, 0);
			}
			frame.close();
		},
	});
	async function read() {
		if (reading) {
			return;
		}
		reading = true;
		const end = target;
		try {
			const key = video.frames[end]?.key ?? -1;
			if (key < 0) {
				delete element.dataset['capturePending'];
				context.clearRect(0, 0, element.width, element.height);
				sent = end;
				return;
			}
			const start = sent < key || sent >= end ? key : sent + 1;
			const base = video.frames[start]!.offset;
			const buffer = await video.bytes.slice(base, video.frames[end + 1]?.offset).arrayBuffer();
			if (disposed) {
				return;
			}
			// Discard stale seeks, but finish a read that still advances playback toward the cursor.
			if (target < end || video.frames[target]?.key !== key) {
				return;
			}
			if (start === key) {
				decoder.reset();
				decoder.configure({ codec: video.frames[key]!.codec!, optimizeForLatency: true });
			}
			for (let i = start; i <= end; i++) {
				const frame = video.frames[i]!;
				const size = (video.frames[i + 1]?.offset ?? video.bytes.size) - frame.offset;
				decoder.decode(
					new EncodedVideoChunk({
						type: i === key ? 'key' : 'delta',
						timestamp: video.times[i]!,
						data: new Uint8Array(buffer, frame.offset - base, size),
					}),
				);
			}
			sent = end;
			// A decoder may hold the last frame even with low latency enabled.
			// Flush only after seeking settles. The next decode then needs a keyframe.
			if (end === target) {
				flushTimer = window.setTimeout(() => {
					if (decoder.state === 'configured') {
						sent = -1;
						void decoder.flush().catch((error: unknown) => {
							if (!(error instanceof DOMException && error.name === 'AbortError')) {
								fail();
							}
						});
					}
				}, 150);
			}
		} catch {
			fail();
		} finally {
			reading = false;
			if (!disposed && target !== end) {
				void read();
			}
		}
	}
	return {
		seek: (next: number) => {
			if (next === target) {
				return;
			}
			clearTimeout(flushTimer);
			element.dataset['capturePending'] = '';
			target = next;
			void read();
		},
		close() {
			disposed = true;
			clearTimeout(flushTimer);
			if (decoder.state !== 'closed') {
				decoder.close();
			}
		},
	};
}
