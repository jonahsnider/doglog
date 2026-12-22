export function suggestedResume(now: Date) {
	const resume = new Date(now);
	const tomorrow = now.getHours() >= 18;
	if (tomorrow) {
		resume.setDate(now.getDate() + 1);
	}
	resume.setHours(tomorrow ? 8 : 18, 0, 0, 0);
	return { label: tomorrow ? 'Until 8 AM tomorrow' : 'Until 6 PM today', until: resume.getTime() };
}
