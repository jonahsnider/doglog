import { Icon, type IconSize } from '@astryxdesign/core/Icon';
import {
	ClaudeAI,
	ClaudeCode,
	CodexLight,
	CursorLight,
	Devin,
	Gemini,
	GitHubCopilotLight,
	GoogleAntigravity,
	OpenAILight,
	Raycast,
	VisualStudioCode,
	ZedLight,
} from '@ridemountainpig/svgl-react';
import BotIcon from 'lucide-react/icons/bot';
import type { ComponentType, SVGProps } from 'react';
import '@/components/agents-field.css';

type Logo = ComponentType<SVGProps<SVGSVGElement>>;

// Agents name themselves, so this only picks a logo for what they say they are. Checked in order, the first match wins.
const logos: [RegExp, Logo][] = [
	[/\bclaude code\b/iu, ClaudeCode],
	[/\bclaude\b/iu, ClaudeAI],
	[/\bcodex\b/iu, CodexLight],
	[/\b(chatgpt|openai)\b/iu, OpenAILight],
	[/\bcursor\b/iu, CursorLight],
	[/\bcopilot\b/iu, GitHubCopilotLight],
	[/\b(visual studio code|vs ?code)\b/iu, VisualStudioCode],
	[/\bantigravity\b/iu, GoogleAntigravity],
	[/\bgemini\b/iu, Gemini],
	[/\bdevin\b/iu, Devin],
	[/\bzed\b/iu, ZedLight],
	[/\braycast\b/iu, Raycast],
];

/** The logo of the agent a client name names, or a generic one */
export function AgentIcon({ name, size }: { name: string; size: IconSize }) {
	const Logo = logos.find(([pattern]) => pattern.test(name))?.[1];
	return Logo ? <Icon icon={Logo} size={size} data-agent-icon /> : <Icon icon={BotIcon} size={size} />;
}
