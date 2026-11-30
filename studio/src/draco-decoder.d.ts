declare module 'draco3d/draco_decoder_nodejs.js' {
	import type { createDecoderModule } from 'draco3d';

	const createDecoder: typeof createDecoderModule;
	export default createDecoder;
}
