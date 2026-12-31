const xzMagic = [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00];
const zstdMagic = [0x28, 0xb5, 0x2f, 0xfd];

export function isZstd(header: Uint8Array): boolean {
	return zstdMagic.every((byte, index) => header[index] === byte);
}

export function isCompressedLog(header: Uint8Array): boolean {
	return isZstd(header) || xzMagic.every((byte, index) => header[index] === byte);
}
