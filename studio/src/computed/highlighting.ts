import {
	defineLanguageFacet,
	languageDataProp,
	HighlightStyle,
	Language,
	syntaxHighlighting,
} from '@codemirror/language';
// react-doctor-disable-next-line react-doctor/prefer-dynamic-import -- Only loaded with the lazy formula editor
import { Decoration, EditorView } from '@codemirror/view';
import { type Input, Parser, type PartialParse, type TreeFragment } from '@lezer/common';
import { styleTags, tags } from '@lezer/highlight';
import { parser } from '@team581/log-formula';
import { splitTarget } from '@/computed/target';

const data = defineLanguageFacet();
const formulaParser = parser.configure({
	props: [
		languageDataProp.add({ Formula: data }),
		styleTags({
			Number: tags.number,
			String: tags.special(tags.string),
			Unit: tags.unit,
			'Entry Path': tags.string,
			'Call/Identifier': tags.function(tags.variableName),
			'Definition/Identifier': tags.definition(tags.variableName),
			Variable: tags.variableName,
			'true false': tags.bool,
			'not and or in': tags.operatorKeyword,
			'CompareOp "+" "-" "*" "/" "%" "^" "!" "&&" "||" "=" "?" ":"': tags.operator,
			'( )': tags.paren,
			'[ ]': tags.squareBracket,
		}),
	],
});

/**
 * Parses the editor's text with its target blanked out, since the language doesn't have it, see `splitTarget()`. The
 * text keeps its length, so nodes are where they are in the editor.
 */
class TargetParser extends Parser {
	createParse(
		input: Input,
		_fragments: readonly TreeFragment[],
		ranges: readonly { from: number; to: number }[],
	): PartialParse {
		const text = splitTarget(input.read(0, input.length)).formula;
		// Formulas are short, so they're parsed again whole instead of reusing earlier trees
		return formulaParser.createParse(
			{
				length: text.length,
				lineChunks: false,
				chunk: (from) => text.slice(from),
				read: (from, to) => text.slice(from, to),
			},
			[],
			ranges,
		);
	}
}

export const language = new Language(data, new TargetParser(), [], 'formula');

// The target isn't in the syntax tree, so it's highlighted on its own
const targetHighlight = EditorView.decorations.compute(['doc'], (state) => {
	const { name, nameSpan, unitSpan } = splitTarget(state.doc.toString());
	if (name === undefined) {
		return Decoration.none;
	}
	const marks = [Decoration.mark({ class: 'cm-formula-target' }).range(nameSpan.from, nameSpan.to)];
	if (unitSpan !== undefined) {
		marks.push(Decoration.mark({ class: 'cm-formula-target-unit' }).range(unitSpan.from, unitSpan.to));
	}
	return Decoration.set(marks);
});

// Colors from the theme, so they follow light and dark mode
const highlightStyle = HighlightStyle.define([
	{ tag: [tags.number, tags.bool, tags.special(tags.string)], color: 'var(--color-text-accent)' },
	{ tag: tags.unit, color: 'var(--color-text-secondary)' },
	{ tag: tags.string, color: 'var(--color-text-success)' },
	{ tag: tags.function(tags.variableName), color: 'var(--color-text-warning)' },
	{ tag: [tags.operator, tags.operatorKeyword], color: 'var(--color-text-secondary)' },
]);

export const highlighting = [syntaxHighlighting(highlightStyle), targetHighlight];
