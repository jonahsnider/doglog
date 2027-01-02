import { Quaternion, Vector3 } from 'three';
import * as z from 'zod';
import { aprilTagFamilies } from '@/three/apriltag-patterns';
import type { CameraMatch } from '@/widgets/field/camera-match';
import { detectTags } from '@/widgets/video/detect-tags';
import { estimateCamera } from '@/widgets/video/estimate-camera';

export type CameraMatchResult = { match: CameraMatch } | { failure: 'tags' | 'pose' | 'analysis' };

const modelSchema = z.object({
	nodes: z.array(
		z.object({
			extras: z.object({ aprilTag: z.number().optional() }).optional(),
			translation: z.tuple([z.number(), z.number(), z.number()]).optional(),
			rotation: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
		}),
	),
});

/** The frame to match, and the URL of the 3D model of the season's field it's from, which has tag36h11 tags */
export type CameraMatchRequest = { image: ImageData; model: string };

/** Read the same official tag poses the field renders, without decoding the model's meshes or textures. */
async function fieldTags(model: string) {
	const response = await fetch(model);
	if (!response.ok) {
		throw new Error('Could not load the field model');
	}
	const binary = await response.arrayBuffer();
	// The bundled GLB starts with a 12-byte file header and an 8-byte JSON chunk header.
	const length = new DataView(binary).getUint32(12, true);
	const { nodes } = modelSchema.parse(JSON.parse(new TextDecoder().decode(new Uint8Array(binary, 20, length))));
	const tags = new Map<number, { position: Vector3; rotation: Quaternion }>();
	for (const { extras, translation, rotation } of nodes) {
		if (extras?.aprilTag !== undefined) {
			tags.set(extras.aprilTag, {
				position: new Vector3(...(translation ?? [0, 0, 0])),
				rotation: new Quaternion(...(rotation ?? [0, 0, 0, 1])),
			});
		}
	}
	return tags;
}

async function matchFrame({ image, model }: CameraMatchRequest): Promise<CameraMatchResult> {
	const layout = await fieldTags(model);
	const observations = detectTags(image, [...layout.keys()]).flatMap(({ id, corners }) => {
		const pose = layout.get(id);
		return pose ? [{ ...pose, corners }] : [];
	});
	if (observations.length < 2) {
		return { failure: 'tags' };
	}
	const match = estimateCamera(observations, aprilTagFamilies.tag36h11.size, image.width, image.height);
	return match ? { match } : { failure: 'pose' };
}

addEventListener('message', (event: MessageEvent<CameraMatchRequest>) => {
	void matchFrame(event.data).then(
		(result) => postMessage(result),
		() => postMessage({ failure: 'analysis' } satisfies CameraMatchResult),
	);
});
