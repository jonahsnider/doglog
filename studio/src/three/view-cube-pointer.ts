// Whether the pointer is over a 3D scene's view cube, which the scene's own pointer handling leaves to it

/** The canvases with the pointer over their view cube */
const pointed = new WeakSet<HTMLCanvasElement>();

export function setOverViewCube(canvas: HTMLCanvasElement, over: boolean): void {
	if (over) {
		pointed.add(canvas);
	} else {
		pointed.delete(canvas);
	}
}

/** Whether the pointer is over a canvas's view cube, so the scene's own clicks leave it to the cube */
export function isOverViewCube(canvas: HTMLCanvasElement): boolean {
	return pointed.has(canvas);
}
