// Tints the nodes selected or pointed at in the Robot editor. Merged meshes record each vertex's node in a `node`
// attribute, see `ModelMerger`, and a texture with a byte per node says how to tint it.
import { Color, DataTexture, type Material, RedFormat, UnsignedByteType } from 'three';

const width = 2048;

/** A node's tint, flags combined */
export const selected = 1;
export const hovered = 2;

export class NodeHighlight {
	readonly #flags: Uint8Array;
	readonly #texture: DataTexture;
	readonly #color = { value: new Color() };
	readonly #patched = new WeakSet<Material>();

	constructor(nodes: number) {
		const height = Math.max(1, Math.ceil(nodes / width));
		this.#flags = new Uint8Array(width * height);
		this.#texture = new DataTexture(this.#flags, width, height, RedFormat, UnsignedByteType);
		this.#texture.needsUpdate = true;
	}

	/** Each node's flags, in the order of the model's nodes */
	set(flags: Uint8Array): void {
		this.#flags.set(flags);
		this.#texture.needsUpdate = true;
	}

	setColor(color: string): void {
		this.#color.value.set(color);
	}

	/** Tint meshes drawn with a material by their `node` attribute, see `NodeHighlight` */
	patch(material: Material): void {
		if (this.#patched.has(material)) {
			return;
		}
		this.#patched.add(material);
		// After the material's own changes, ex. its vertices' depth offsets
		const previous = material.onBeforeCompile.bind(material);
		const previousKey = material.customProgramCacheKey();
		material.customProgramCacheKey = () => `${previousKey} node-highlight`;
		material.onBeforeCompile = (shader, renderer) => {
			previous(shader, renderer);
			shader.uniforms['nodeFlags'] = { value: this.#texture };
			shader.uniforms['highlightColor'] = this.#color;
			shader.vertexShader = shader.vertexShader
				.replace(
					'#include <common>',
					'#include <common>\nattribute float node;\nuniform sampler2D nodeFlags;\nvarying float vNodeFlags;',
				)
				.replace(
					'#include <begin_vertex>',
					`#include <begin_vertex>\nvNodeFlags = texelFetch(nodeFlags, ivec2(int(mod(node, ${width}.0)), int(node / ${width}.0)), 0).r * 255.0;`,
				);
			shader.fragmentShader = shader.fragmentShader
				.replace('#include <common>', '#include <common>\nuniform vec3 highlightColor;\nvarying float vNodeFlags;')
				.replace(
					'#include <dithering_fragment>',
					`#include <dithering_fragment>
					float tint = mod(vNodeFlags + 0.5, 2.0) >= 1.0 ? 0.5 : 0.0;
					tint = vNodeFlags >= ${hovered - 0.5} ? tint + 0.25 : tint;
					gl_FragColor.rgb = mix(gl_FragColor.rgb, highlightColor, tint);`,
				);
		};
		// Materials drawn before they were patched compile again
		material.needsUpdate = true;
	}

	dispose(): void {
		this.#texture.dispose();
	}
}
