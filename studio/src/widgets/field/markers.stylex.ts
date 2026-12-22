import * as stylex from '@stylexjs/stylex';

/** The field widget, so the controls under it can hide while it isn't hovered or focused */
export const fieldMarker: ReturnType<typeof stylex.defineMarker> = stylex.defineMarker();

export const toolStyles = stylex.create({
	pencil: {
		cursor:
			'url("data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2224%22 height=%2224%22 viewBox=%220 0 24 24%22%3E%3Cpath d=%22M2 22L4 15L17 2Q18 1 21 4L22 6L9 20Z%22 stroke=%22black%22 stroke-width=%221.5%22 fill=%22white%22/%3E%3Cpath d=%22M4 15L9 20M14 5L19 10M2 22L5 19%22 stroke=%22black%22 stroke-width=%221.5%22/%3E%3C/svg%3E") 2 22, crosshair',
	},
});
