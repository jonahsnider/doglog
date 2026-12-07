/** A field's AprilTags, shared by the renderer and detector */
export type AprilTagFamily = {
	readonly name: 'tag16h5' | 'tag36h11';
	/** The tag's black square across, in meters */
	readonly size: number;
	/** Squares across the tag's black square, its payload and black border */
	readonly squares: number;
	/** Wrong bits a detection can correct. 16h5 corrects none, since its few bits make other shapes decode as tags. */
	readonly maxBitErrors: number;
	/** The payload of each tag by ID, left to right and top to bottom */
	readonly patterns: readonly string[];
};

/**
 * Each code's payload, from the family's `bit_x` and `bit_y` in the AprilTag library, as row-major indices of the
 * payload's squares in the order their bits appear in the code, most significant first
 */
function patterns(codes: readonly number[], bitIndices: readonly number[]) {
	return codes.map((code) => {
		const bits = code.toString(2).padStart(bitIndices.length, '0');
		const pattern: string[] = [];
		for (const [i, index] of bitIndices.entries()) {
			pattern[index] = bits.charAt(i);
		}
		return pattern.join('');
	});
}

/** The 2023 field's tags, codes from the AprilTag library's tag16h5.c. Only the IDs used by the field are included. */
const tag16h5: AprilTagFamily = {
	name: 'tag16h5',
	size: 6 * 0.0254,
	squares: 6,
	maxBitErrors: 0,
	patterns: patterns(
		[0x27c8, 0x31b6, 0x3859, 0x569c, 0x6c76, 0x7ddb, 0xaf09, 0xf5a1, 0xfb8b],
		[0, 1, 2, 5, 3, 7, 11, 6, 15, 14, 13, 10, 12, 8, 4, 9],
	),
};

/** The 2024 field's tags onward, codes from tag36h11.c. Only the IDs used by the fields are included. */
const tag36h11: AprilTagFamily = {
	name: 'tag36h11',
	size: 6.5 * 0.0254,
	squares: 8,
	maxBitErrors: 2,
	patterns: patterns(
		[
			0xd7e00984b, 0xdda664ca7, 0xdc4a1c821, 0xe17b470e9, 0xef91d01b1, 0xf429cdd73, 0x05da29225, 0x1106cba43,
			0x223bed79d, 0x21f51213c, 0x33eb19ca6, 0x3f76eb0f8, 0x469a97414, 0x45dcfe0b0, 0x4a6465f72, 0x51801db96,
			0x5eb946b4e, 0x68a7cc2ec, 0x6f0ba2652, 0x78765559d, 0x87b83d129, 0x86cc4a5c5, 0x8b64df90f, 0x9c577b611,
			0xa3810f2f5, 0xaf4d75b83, 0xb59a03fef, 0xbb1096f85, 0xd1b92fc76, 0xd0dd509d2, 0xe2cfda160, 0x2ff497c63,
			0x47240671b,
		],
		[
			0, 1, 2, 3, 4, 7, 8, 9, 14, 5, 11, 17, 23, 29, 10, 16, 22, 15, 35, 34, 33, 32, 31, 28, 27, 26, 21, 30, 24, 18, 12,
			6, 25, 19, 13, 20,
		],
	),
};

export const aprilTagFamilies = { tag16h5, tag36h11 };
