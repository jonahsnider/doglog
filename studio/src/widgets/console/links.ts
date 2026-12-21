type Platform = 'web' | 'windows' | 'unix';

function localPath(url: URL, platform: Platform) {
	if (platform === 'web' || url.host || url.search || url.hash) {
		return undefined;
	}
	const path = decodeURIComponent(url.pathname);
	// Check after decoding so escaped separators can't turn a local path into a network share.
	if (path.startsWith('//') || path.includes('\\') || path.includes('\0')) {
		return undefined;
	}
	const drive = /^\/[a-z]:\//iu.test(path);
	if (platform === 'windows') {
		return drive ? path.slice(1) : undefined;
	}
	return drive ? undefined : path;
}

export function consoleLinks(text: string, platform: Platform) {
	const links: { start: number; end: number; href: string; path?: string }[] = [];
	for (const match of text.matchAll(/\b(?:https?|file):\/\/[^\s<>"`]+/giu)) {
		// Leave sentence punctuation and surrounding brackets outside the link.
		let end = match[0].length;
		while (".,;:!?'".includes(match[0][end - 1]!)) {
			end--;
		}
		let href = match[0].slice(0, end);
		for (const [open, close] of [
			['(', ')'],
			['[', ']'],
			['{', '}'],
		] as const) {
			if (href.endsWith(close) && href.split(close).length > href.split(open).length) {
				href = href.slice(0, -1);
			}
		}
		try {
			const url = new URL(href);
			const link = { start: match.index, end: match.index + href.length, href };
			if (url.protocol === 'file:') {
				const path = localPath(url, platform);
				if (path !== undefined) {
					links.push({ ...link, path });
				}
			} else if (!url.username && !url.password) {
				links.push(link);
			}
		} catch {
			// Malformed URLs and invalid percent escapes in file paths stay plain text.
		}
	}
	return links;
}
