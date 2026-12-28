export type LogVideo = {
	bytes: Blob;
	times: Float64Array;
	frames: { offset: number; key: number; codec: string | undefined }[];
};

export type VideoRecord = { time: number; bytes: Uint8Array };

export function isVideoType(type: string): boolean {
	return type === 'video:h264' || type === 'video:h265' || type === 'video:vp8';
}

const hex = (value: number) => value.toString(16).padStart(2, '0').toUpperCase();

// The HEVC SPS starts with one byte of layer information, then profile_tier_level.
// Remove Annex B emulation prevention bytes before reading the 12-byte general profile.
function hevcCodec(bytes: Uint8Array, start: number): string | undefined {
	const profile: number[] = [];
	for (let i = start; i < bytes.length && profile.length < 12; i++) {
		if (bytes[i - 2] === 0 && bytes[i - 1] === 0) {
			if (bytes[i] === 1) {
				return undefined;
			}
			if (bytes[i] === 3) {
				continue;
			}
		}
		profile.push(bytes[i]!);
	}
	if (profile.length < 12) {
		return undefined;
	}
	const first = profile[0]!;
	const space = ['', 'A', 'B', 'C'][first >> 6];
	const tier = (first & 32) === 0 ? 'L' : 'H';
	// The codec string numbers compatibility flags from the least significant bit.
	let compatibility = 0;
	for (let i = 0; i < 32; i++) {
		if ((profile[1 + (i >> 3)]! & (128 >> (i % 8))) !== 0) {
			compatibility += 2 ** i;
		}
	}
	const constraints = profile.slice(5, 11);
	while (constraints.at(-1) === 0) {
		constraints.pop();
	}
	return [
		`hev1.${space}${first & 31}`,
		compatibility.toString(16).toUpperCase(),
		`${tier}${profile[11]}`,
		...constraints.map((byte) => hex(byte)),
	].join('.');
}

// Return the decoder configuration only at independently decodable frames.
// Stop at the first picture slice so we never scan the compressed image itself.
function keyCodec(type: string, bytes: Uint8Array): string | undefined {
	if (type === 'video:vp8') {
		return bytes.length >= 10 && (bytes[0]! & 1) === 0 && bytes[3] === 0x9d && bytes[4] === 1 && bytes[5] === 0x2a
			? 'vp8'
			: undefined;
	}
	const hevc = type === 'video:h265';
	let codec: string | undefined;
	let vps = false;
	let pps = false;
	for (let i = 2; i + 1 < bytes.length; i++) {
		if (bytes[i] !== 1 || bytes[i - 1] !== 0 || bytes[i - 2] !== 0) {
			continue;
		}
		const header = bytes[i + 1]!;
		if (hevc) {
			const nal = (header >> 1) & 63;
			if (nal <= 31) {
				return nal >= 16 && nal <= 21 && vps && pps ? codec : undefined;
			}
			if (nal === 32) {
				vps = true;
			}
			if (nal === 33) {
				codec = hevcCodec(bytes, i + 4);
			}
			if (nal === 34) {
				pps = true;
			}
		} else {
			const nal = header & 31;
			if (nal >= 1 && nal <= 5) {
				return nal === 5 && pps ? codec : undefined;
			}
			if (nal === 7 && i + 4 < bytes.length) {
				codec = `avc1.${hex(bytes[i + 2]!)}${hex(bytes[i + 3]!)}${hex(bytes[i + 4]!)}`;
			}
			if (nal === 8) {
				pps = true;
			}
		}
	}
	return undefined;
}

export function indexVideo(type: string, records: VideoRecord[]): LogVideo {
	const frames: LogVideo['frames'] = [];
	let key = -1;
	let offset = 0;
	const sorted = records.toSorted((a, b) => a.time - b.time);
	const parts = sorted.map(({ bytes }) => {
		const codec = keyCodec(type, bytes);
		if (codec !== undefined) {
			key = frames.length;
		}
		frames.push({ offset, key, codec });
		offset += bytes.length;
		return bytes.buffer instanceof ArrayBuffer
			? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
			: bytes.slice();
	});
	return { bytes: new Blob(parts), frames, times: Float64Array.from(sorted, (r) => r.time) };
}
