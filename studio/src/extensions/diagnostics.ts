type Diagnostic = {
	key: string;
	paneId: string;
	level: 'info' | 'warn' | 'error' | 'fatal';
	message: string;
	time: number;
};
const messages: Diagnostic[] = [];
export function reportDiagnostic(key: string, paneId: string, level: Diagnostic['level'], message: string) {
	messages.push({ key, paneId, level, message: message.slice(0, 4096), time: Date.now() });
	if (messages.length > 100) {
		messages.shift();
	}
}
export function getDiagnostics(): readonly Diagnostic[] {
	return messages;
}
export function clearDiagnostics(key: string) {
	for (let i = messages.length - 1; i >= 0; i--) {
		if (messages[i]?.key === key) {
			messages.splice(i, 1);
		}
	}
}
