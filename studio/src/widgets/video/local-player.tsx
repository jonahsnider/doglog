import { useEffect, useImperativeHandle, useRef } from 'react';
import * as stylex from '@stylexjs/stylex';
import { isIOSDevice, isMobileDevice } from '@/lib/mobile-layout';
import { type Player, type PlayerProps, videoStyles } from '@/widgets/video/player';
import { frameLength } from '@/widgets/video/state';

const macDesktop = STUDIO_DESKTOP && navigator.userAgent.includes('Mac');
/** Longest time (s) between frames the cursor moves on from a presented frame, ex. when frames were skipped */
const maxInterval = 0.25;

/** Plays a video file at `url` */
export function LocalPlayer({ url, muted, ref, onInfo }: PlayerProps & { url: string }) {
	const videoRef = useRef<HTMLVideoElement>(null);
	// Where to seek once the current seek is done, so fast scrubbing doesn't queue up seeks
	const pendingSeek = useRef<number>(undefined);
	/**
	 * The last frame presented: its time (s), the animation frame (ms) it's drawn in, so it's on screen with what the
	 * page draws then, and how far (s) it was from the frame before it
	 */
	const presented = useRef<{ time: number; drawnAt: number; interval: number }>(undefined);

	useEffect(() => {
		presented.current = undefined;
		const video = videoRef.current;
		if (!video?.requestVideoFrameCallback) {
			return undefined;
		}
		// Only while playing, since a pending callback has the webview update the page every frame, even while paused
		let frame: number | undefined;
		const onFrame: VideoFrameRequestCallback = (now, { mediaTime }) => {
			if (!video.seeking && pendingSeek.current === undefined) {
				const last = presented.current;
				const interval = last && mediaTime > last.time ? mediaTime - last.time : frameLength;
				presented.current = { time: mediaTime, drawnAt: now, interval: Math.min(interval, maxInterval) };
			}
			frame = video.paused ? undefined : video.requestVideoFrameCallback(onFrame);
		};
		const stop = () => {
			if (frame !== undefined) {
				video.cancelVideoFrameCallback(frame);
				frame = undefined;
			}
		};
		const start = () => {
			stop();
			frame = video.requestVideoFrameCallback(onFrame);
		};
		if (!video.paused) {
			start();
		}
		video.addEventListener('play', start);
		video.addEventListener('pause', stop);
		return () => {
			stop();
			video.removeEventListener('play', start);
			video.removeEventListener('pause', stop);
		};
	}, []);

	// Captures wait for the frame being seeked to. Set on the element right away, the seek event comes after a capture checks.
	const setPending = (pending: boolean) => {
		const video = videoRef.current;
		if (video) {
			if (pending) {
				presented.current = undefined;
				video.dataset['capturePending'] = '';
			} else {
				delete video.dataset['capturePending'];
			}
		}
	};

	useImperativeHandle(
		ref,
		(): Player => ({
			// Chromium and WebKit play up to 16×, but the audio cuts out above 4× and fewer frames are decoded
			maxRate: 8,
			// The media clock can take several hundred milliseconds to start after play or seek.
			// Seeking again during that lag can restart the delay rather than catch up.
			playbackSeekTolerance: 0.75,
			// Compare against the newest request so reversing a scrub can replace an already queued seek.
			time: () => pendingSeek.current ?? videoRef.current?.currentTime ?? 0,
			playbackTime: () => {
				const video = videoRef.current;
				if (!video?.requestVideoFrameCallback || (video.paused && !video.ended)) {
					return undefined;
				}
				if (video.seeking || pendingSeek.current !== undefined) {
					return null;
				}
				const frame = presented.current;
				if (video.ended || !frame) {
					return video.ended ? video.duration : null;
				}
				// Moves on from the presented frame as the video plays, so the cursor doesn't step at the video's frame
				// rate, but not past the next frame, so it still waits when the video does
				const elapsed = (Math.max(0, performance.now() - frame.drawnAt) / 1000) * video.playbackRate;
				return frame.time + Math.min(elapsed, frame.interval);
			},
			seek: (time) => {
				const video = videoRef.current;
				if (!video) {
					return;
				}
				// `seeking` can clear before `seeked` drains the queue. Replace the queued target even in that gap.
				if (video.seeking || pendingSeek.current !== undefined) {
					pendingSeek.current = time;
				} else if (video.currentTime !== time) {
					setPending(true);
					video.currentTime = time;
				}
			},
			play: () => {
				if (videoRef.current?.paused === true) {
					// Rejects when paused again before it starts
					videoRef.current.play().catch(() => undefined);
				}
			},
			pause: () => {
				const video = videoRef.current;
				if (video?.paused === false) {
					video.pause();
					// After playback the macOS desktop webview can stop presenting paused seeks. Reset its media state
					// without starting playback again, keeping the latest requested position across the reload.
					if (macDesktop) {
						const time = pendingSeek.current ?? video.currentTime;
						pendingSeek.current = undefined;
						setPending(true);
						video.load();
						video.currentTime = time;
					}
				}
			},
			setRate: (rate) => {
				if (videoRef.current && videoRef.current.playbackRate !== rate) {
					videoRef.current.playbackRate = rate;
				}
			},
			captureFrame: () => {
				const video = videoRef.current;
				if (
					!video ||
					video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
					video.seeking ||
					pendingSeek.current !== undefined
				) {
					return undefined;
				}
				const canvas = document.createElement('canvas');
				// Preserve small tags in wide shots without allocating a full-resolution buffer for very large videos.
				const scale = Math.min(1, 2560 / Math.max(video.videoWidth, video.videoHeight));
				canvas.width = Math.round(video.videoWidth * scale);
				canvas.height = Math.round(video.videoHeight * scale);
				const context = canvas.getContext('2d');
				if (context) {
					context.drawImage(video, 0, 0, canvas.width, canvas.height);
					return canvas;
				}
				return undefined;
			},
		}),
		[],
	);

	return (
		// oxlint-disable-next-line jsx-a11y/media-has-caption -- Match videos are the user's own files, which rarely have captions
		<video
			ref={videoRef}
			src={url}
			// Frames of videos from other origins, ex. the team's storage, can only be read when they're loaded with CORS
			crossOrigin="anonymous"
			muted={muted}
			playsInline
			disablePictureInPicture
			// iOS never preloads frames, and with `auto` it doesn't load them for a seek either
			preload={isIOSDevice() ? 'metadata' : 'auto'}
			data-capture-pending
			{...stylex.props(videoStyles.fit)}
			onLoadedMetadata={({ currentTarget: video }) => {
				if (isMobileDevice() && !video.seeking && pendingSeek.current === undefined) {
					// Until it's played or seeked, iOS doesn't load a video's frames and the Android app covers them with a
					// placeholder poster
					const { currentTime } = video;
					setPending(true);
					video.currentTime = currentTime;
				}
				onInfo({ duration: video.duration });
			}}
			onLoadedData={({ currentTarget: video }) => {
				if (!video.seeking && pendingSeek.current === undefined) {
					setPending(false);
				}
			}}
			onSeeked={({ currentTarget: video }) => {
				const finishSeek = () => {
					// A new seek can start before the previous seek's event arrives.
					if (video !== videoRef.current || video.seeking) {
						return;
					}
					const next = pendingSeek.current;
					pendingSeek.current = undefined;
					if (next === undefined || next === video.currentTime) {
						// iOS can finish the first seek before it has the frame, `onLoadedData` follows
						setPending(video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA);
					} else {
						setPending(true);
						video.currentTime = next;
					}
				};
				if (macDesktop && video.paused && pendingSeek.current !== undefined) {
					// Give the webview a rendering turn when scrubbing, without delaying playback seeks.
					requestAnimationFrame(finishSeek);
				} else {
					finishSeek();
				}
			}}
			onError={({ currentTarget: video }) => {
				// Android's placeholder poster can't load with CORS, which fires this event without an error in the video
				if (!video.error) {
					return;
				}
				const { code } = video.error;
				// A bucket without CORS rules can still play its videos, without reading their frames
				if (video.crossOrigin !== null && code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED) {
					video.crossOrigin = null;
					video.load();
					return;
				}
				setPending(false);
				onInfo({
					error:
						code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED || code === MediaError.MEDIA_ERR_DECODE
							? {
									title: "Studio can't play this video's format",
									description: 'Convert it to an MP4 video with H.264, which every browser can play.',
								}
							: { title: "Couldn't play the video", description: 'The file might have been moved or changed.' },
				});
			}}
		/>
	);
}
