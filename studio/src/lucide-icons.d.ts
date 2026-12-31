declare module 'virtual:lucide-icons' {
	/** Each icon's SVG elements by its name, ex. `chart-line` */
	const icons: Readonly<Record<string, readonly (readonly [tag: string, attributes: Record<string, string>])[]>>;
	export default icons;
}
