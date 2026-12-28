/**
 * Material props to draw at `opacity`. Depth is still written, so only the surfaces nearest the camera are blended.
 * Both are always set, since React Three Fiber resets an `opacity` that's no longer passed to a line to 0. Give
 * materials `key={opacity}` too, Three doesn't recompile one that becomes see-through.
 */
export const seeThrough = (opacity: number) => ({ transparent: opacity < 1, opacity });
