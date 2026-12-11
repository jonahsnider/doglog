/** Short hash of the commit Studio was built from. The web build keeps it in the cached page, not in chunks. */
export const studioCommit = STUDIO_NATIVE
	? STUDIO_NATIVE_COMMIT
	: (document.head.querySelector<HTMLMetaElement>('meta[name="doglog-studio-commit"]')?.content ?? null);
