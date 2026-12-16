import { acceptCompletion, closeBrackets } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
// react-doctor-disable-next-line react-doctor/prefer-dynamic-import -- Only loaded with the lazy formula editor
import { EditorState, type Range, StateEffect, StateField } from '@codemirror/state';
// react-doctor-disable-next-line react-doctor/prefer-dynamic-import -- Only loaded with the lazy formula editor
import {
	Decoration,
	type DecorationSet,
	EditorView,
	keymap,
	lineNumbers,
	placeholder,
	WidgetType,
} from '@codemirror/view';
import { type RefObject, useEffect, useEffectEvent, useRef } from 'react';
import type { FormulaHint } from '@/computed/hints';
import { type FormulaContext, formulaLanguage } from '@/computed/language';

class HintWidget extends WidgetType {
	private readonly hint: FormulaHint;

	constructor(hint: FormulaHint) {
		super();
		this.hint = hint;
	}

	override eq(other: HintWidget): boolean {
		return other.hint.text === this.hint.text && other.hint.kind === this.hint.kind;
	}

	toDOM(): HTMLElement {
		const element = document.createElement('span');
		element.className = `cm-formula-hint cm-formula-hint-${this.hint.kind}`;
		element.textContent = this.hint.text;
		element.setAttribute('aria-hidden', 'true');
		return element;
	}
}

const setHints = StateEffect.define<readonly FormulaHint[]>();

/** Hints are placed by the React side, which checks the text, and moved with the text until it places them again */
const hintField = StateField.define<DecorationSet>({
	create: () => Decoration.none,
	update(hints, transaction) {
		const effect = transaction.effects.find((candidate) => candidate.is(setHints));
		if (!effect) {
			// oxlint-disable-next-line unicorn/no-array-callback-reference -- A decoration set, moved by the changes
			return hints.map(transaction.changes);
		}
		const { doc } = transaction.state;
		const ranges: Range<Decoration>[] = effect.value.flatMap((hint) => {
			if (hint.at > doc.length) {
				return [];
			}
			// Steps and the result go at the end of their line, units right after their entry
			const at = hint.kind === 'unit' ? hint.at : doc.lineAt(hint.at).to;
			return [Decoration.widget({ widget: new HintWidget(hint), side: hint.kind === 'unit' ? 1 : 2 }).range(at)];
		});
		return Decoration.set(ranges, true);
	},
	provide: (field) => EditorView.decorations.from(field),
});

const theme = EditorView.theme({
	'&': {
		backgroundColor: 'var(--color-background-surface)',
		border: '1px solid var(--color-border)',
		borderRadius: 'var(--radius-element)',
		fontSize: 'var(--text-code-size)',
	},
	// Room for a few lines of definitions, scrolling past that
	'.cm-scroller': { minHeight: '10rem', maxHeight: '18rem', overflow: 'auto' },
	// Like Astryx's text fields, iOS zooms the page into text under 16px when it's focused, pushing tooltips off screen
	'@media (pointer: coarse)': {
		'@supports (-webkit-touch-callout: none)': {
			'.cm-scroller': { fontSize: 'max(1rem, var(--text-code-size))' },
		},
	},
	// The caret already shows it's focused
	'&.cm-focused': { outline: 'none' },
	'.cm-content': {
		fontFamily: 'var(--font-family-code)',
		paddingBlock: 'var(--spacing-2)',
		caretColor: 'var(--color-text-primary)',
		userSelect: 'text',
	},
	'.cm-line': { paddingInline: 'var(--spacing-3)', lineHeight: '1.5' },
	'.cm-gutters': {
		backgroundColor: 'transparent',
		borderInlineEnd: 'none',
		color: 'var(--color-text-secondary)',
		opacity: 0.6,
	},
	'.cm-lineNumbers .cm-gutterElement': {
		paddingInlineStart: 'var(--spacing-3)',
		paddingInlineEnd: 0,
		lineHeight: '1.5',
		fontFamily: 'var(--font-family-code)',
	},
	// Inline, so a placeholder that wraps doesn't stretch the caret to its height
	'.cm-placeholder': { display: 'inline', color: 'var(--color-text-secondary)' },
	// Inlay hints, quieter than the formula
	'.cm-formula-hint': {
		fontSize: 'var(--text-supporting-size)',
		color: 'var(--color-text-secondary)',
		userSelect: 'none',
		pointerEvents: 'none',
	},
	// Written like a unit in the formula, ex. `[m/s]`
	'.cm-formula-hint-unit': { marginInlineStart: '0.5ch', opacity: 0.7, pointerEvents: 'auto' },
	'.cm-formula-hint-step, .cm-formula-hint-result': {
		marginInlineStart: '2ch',
		paddingInline: 'var(--spacing-1-5)',
		borderRadius: 'var(--radius-element)',
		backgroundColor: 'var(--color-background-muted)',
		whiteSpace: 'nowrap',
	},
	'.cm-formula-hint-result': {
		backgroundColor: 'color-mix(in srgb, var(--color-accent) 20%, transparent)',
		color: 'var(--color-text-primary)',
	},
	'.cm-tooltip': {
		backgroundColor: 'var(--color-background-popover)',
		border: '1px solid var(--color-border)',
		borderRadius: 'var(--radius-element)',
		color: 'var(--color-text-primary)',
	},
	'.cm-tooltip-lint': { padding: 'var(--spacing-1-5)', maxWidth: '20rem' },
	// Room to read an entry's details, like a code editor's hover
	'.cm-formula-details': {
		display: 'flex',
		flexDirection: 'column',
		gap: 'var(--spacing-2)',
		padding: 'var(--spacing-3)',
		minWidth: '14rem',
		maxWidth: '24rem',
		fontSize: 'var(--text-supporting-size)',
		lineHeight: '1.25rem',
	},
	'.cm-formula-details-title': {
		fontFamily: 'var(--font-family-code)',
		fontWeight: 'var(--font-weight-semibold)',
		overflowWrap: 'anywhere',
	},
	// Like the formula's highlighting
	'.cm-formula-target': { color: 'var(--color-text-success)' },
	'.cm-formula-target-unit': { color: 'var(--color-text-secondary)' },
	'.cm-formula-function': { color: 'var(--color-text-warning)' },
	'.cm-formula-parameter': { color: 'var(--color-text-primary)', fontWeight: 'normal' },
	'&:not(.cm-focused) .cm-formula-signature': { display: 'none' },
	'.cm-formula-active': {
		paddingInline: 'var(--spacing-1)',
		backgroundColor: 'var(--color-accent)',
		color: 'var(--color-on-accent)',
		borderRadius: 'var(--radius-element)',
	},
	'.cm-formula-signature': {
		pointerEvents: 'none',
		padding: 'var(--spacing-1-5)',
		maxWidth: 'min(30rem, 85vw)',
		fontSize: 'var(--text-supporting-size)',
	},
	'.cm-formula-type': { color: 'var(--color-text-info)', fontWeight: 'normal' },
	'.cm-formula-details-title > span:not([class])': { color: 'var(--color-text-secondary)', fontWeight: 'normal' },
	'.cm-formula-details dl': {
		display: 'grid',
		gridTemplateColumns: 'auto 1fr',
		columnGap: 'var(--spacing-3)',
		rowGap: 'var(--spacing-1)',
		margin: 0,
		paddingTop: 'var(--spacing-2)',
		borderTop: '1px solid var(--color-border)',
	},
	'.cm-formula-details dt': { color: 'var(--color-text-secondary)' },
	'.cm-formula-details dd': { margin: 0, fontFamily: 'var(--font-family-code)', overflowWrap: 'anywhere' },
	'.cm-formula-details p': { margin: 0, color: 'var(--color-text-secondary)' },
	'.cm-tooltip.cm-completionInfo': { padding: 0 },
	'.cm-tooltip-autocomplete > ul > li[aria-selected]': {
		backgroundColor: 'var(--color-accent)',
		color: 'var(--color-on-accent)',
	},
	'.cm-completionDetail': { color: 'inherit', opacity: 0.7, marginInlineStart: 'var(--spacing-2)' },
	'.cm-diagnostic-error': { borderInlineStartColor: 'var(--color-error)' },
});

/**
 * A formula text field with highlighting, completion, and errors. `onSave` runs on ⌘↵ or Ctrl+Enter, and `onCancel` on
 * Escape when no completion is open.
 */
export function FormulaInput({
	label,
	value,
	onChange,
	onSave,
	onCancel,
	context,
	autoFocus,
	viewRef,
	hints,
}: {
	label: string;
	value: string;
	onChange: (value: string) => void;
	onSave: () => void;
	onCancel: () => void;
	context: FormulaContext;
	autoFocus: boolean;
	/** The editor, ex. to insert text from outside it */
	viewRef?: RefObject<EditorView | null>;
	/** Shown in the text without being part of it, ex. each line's value */
	hints: readonly FormulaHint[];
}) {
	const parentRef = useRef<HTMLDivElement>(null);
	const ownView = useRef<EditorView>(null);
	// The editor is made once, its callbacks read the latest props
	const change = useEffectEvent(onChange);
	const save = useEffectEvent(onSave);
	const cancel = useEffectEvent(onCancel);
	const data = useEffectEvent(() => context.data());
	const entries = useEffectEvent(() => context.entries());
	const time = useEffectEvent(() => context.time());

	// Made once, `value` is only its starting text
	const create = useEffectEvent((parent: HTMLElement) => {
		const latest: FormulaContext = { data, entries, time };
		const view = new EditorView({
			parent,
			state: EditorState.create({
				doc: value,
				extensions: [
					history(),
					closeBrackets(),
					keymap.of([
						{
							key: 'Mod-Enter',
							run: () => {
								save();
								return true;
							},
						},
						{
							key: 'Escape',
							run: () => {
								cancel();
								return true;
							},
						},
						// Tab moves focus as usual when no completion is open
						{ key: 'Tab', run: acceptCompletion },
						...defaultKeymap,
						...historyKeymap,
					]),
					placeholder('Drive.Speed[ft/s] = hypot(Drive.VelocityX, Drive.VelocityY)'),
					// Tells wrapped lines apart from new ones
					lineNumbers(),
					EditorView.lineWrapping,
					EditorView.contentAttributes.of({ 'aria-label': label }),
					theme,
					hintField,
					formulaLanguage(latest),
					EditorView.updateListener.of((update) => {
						if (update.docChanged) {
							change(update.state.doc.toString());
						}
					}),
				],
			}),
		});
		if (autoFocus) {
			view.focus();
		}
		if (viewRef) {
			viewRef.current = view;
		}
		ownView.current = view;
		return view;
	});

	useEffect(() => {
		const view = create(parentRef.current!);
		return () => view.destroy();
	}, []);

	// Values follow the cursor, so they're only placed again when they change
	const placed = useRef('');
	useEffect(() => {
		const next = JSON.stringify(hints);
		if (next !== placed.current) {
			placed.current = next;
			ownView.current?.dispatch({ effects: setHints.of(hints) });
		}
	});

	return <div ref={parentRef} />;
}
