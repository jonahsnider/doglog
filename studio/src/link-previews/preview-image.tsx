import { render } from 'takumi-js';
import { colors, headingFont, logoUrl, previewImageSize, renderOptions } from '@/link-previews/preview-style';

const safePadding = 72;

/** One line, shortened so long names still fit */
const shorten = (text: string, length: number) =>
	text.replaceAll(/\s+/gu, ' ').replace(new RegExp(`^(.{${length - 1}}).{2,}$`, 'u'), '$1…');

/**
 * The generic image centers the Studio wordmark. Shared links center a title instead, ex. the team name or a run, with
 * an optional smaller line under it and a label in the upper-left corner saying what was shared.
 */
export function renderPreviewImage(
	title?: string,
	{ detail, label }: { detail?: string | undefined; label?: string | undefined } = {},
): Promise<Uint8Array<ArrayBuffer>> {
	const name = title === undefined ? undefined : shorten(title, 90);
	const brandedCorner = name !== undefined;
	const logoSize = brandedCorner ? 48 : 160;
	return render(
		<div
			style={{
				display: 'flex',
				alignItems: 'center',
				justifyContent: 'center',
				position: 'relative',
				width: '100%',
				height: '100%',
				padding: safePadding,
				backgroundColor: colors.pane,
				color: colors.text,
				fontFamily: headingFont,
				fontWeight: 600,
			}}
		>
			{label !== undefined && (
				<div
					style={{
						position: 'absolute',
						left: safePadding,
						top: safePadding,
						fontSize: 32,
						color: colors.secondaryText,
					}}
				>
					{label}
				</div>
			)}
			{name !== undefined && (
				<div
					style={{
						display: 'flex',
						flexDirection: 'column',
						alignItems: 'center',
						gap: 20,
						minWidth: 0,
						textAlign: 'center',
						overflowWrap: 'anywhere',
					}}
				>
					<div style={{ fontSize: name.length > 48 ? 60 : 76, lineHeight: 1.05 }}>{name}</div>
					{detail !== undefined && (
						<div style={{ fontSize: 36, lineHeight: 1.2, color: colors.secondaryText, fontWeight: 400 }}>
							{shorten(detail, 70)}
						</div>
					)}
				</div>
			)}
			<div
				style={{
					display: 'flex',
					alignItems: 'center',
					gap: brandedCorner ? 12 : 36,
					fontSize: brandedCorner ? 32 : 112,
					...(brandedCorner && { position: 'absolute', left: safePadding, bottom: safePadding }),
				}}
			>
				<img src={logoUrl} width={logoSize} height={logoSize} alt="" />
				DogLog Studio
			</div>
		</div>,
		{ ...previewImageSize, ...renderOptions, format: 'png' },
	);
}
