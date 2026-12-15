// oxlint-disable-next-line no-warning-comments -- Track the prerelease color formats
// TODO: Check these names against the released color structs and document them in the widget description and spec.
export function colorChannelMax(type: string) {
	switch (type) {
		case 'struct:Color':
		case 'struct:Color[]':
			return 1;
		case 'struct:Color8Bit':
		case 'struct:Color8Bit[]':
			return 255;
		default:
			return undefined;
	}
}
