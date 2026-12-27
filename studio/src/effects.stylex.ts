import * as stylex from '@stylexjs/stylex';

export const effects = stylex.defineConsts({
	// oxlint-disable-next-line studio/no-fractional-opacity -- Match disabled cards and thumbnails. Use color tokens for text and icons.
	dimmedOpacity: 0.5,
	// oxlint-disable-next-line studio/no-fractional-opacity -- Match the low point of the status dot pulse.
	pulseOpacity: 0.5,
	// oxlint-disable-next-line studio/no-hardcoded-color -- Letterboxing and crop markers must stay neutral.
	mediaBlackColor: 'black',
	// oxlint-disable-next-line studio/no-hardcoded-color -- Keep white labels readable even over white footage without tinting it.
	mediaScrimColor: 'rgb(0 0 0 / 60%)',
	// oxlint-disable-next-line studio/no-hardcoded-color -- Keep the quiet zone white around the QR code.
	qrBackgroundColor: 'white',
});
