/** Buildings keep their proportions: close to full height for houses, a little less for what rises above the eleventh floor, so a tower never fills the screen. */
export const shown = (h: number) => Math.min(h, 40) * 0.85 + Math.max(0, h - 40) * 0.6
/** The same in a shader. */
export const HEIGHT = 'float cityHeight(float h) { return min(h, 40.0) * 0.85 + max(0.0, h - 40.0) * 0.6; }'
