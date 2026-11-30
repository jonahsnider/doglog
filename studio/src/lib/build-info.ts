/** Short hash of the commit Studio was built from. The web build keeps it in the cached page, not in chunks. */
export const studioCommit = STUDIO_DESKTOP
	? STUDIO_DESKTOP_COMMIT
	: (document.head.querySelector<HTMLMetaElement>('meta[name="doglog-studio-commit"]')?.content ?? null);
