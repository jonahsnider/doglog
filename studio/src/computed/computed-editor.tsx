import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@/components/dialog';
import { HStack, Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { colorVars, radiusVars, spacingVars, typeScaleVars } from '@astryxdesign/core/theme/tokens.stylex';
// react-doctor-disable-next-line react-doctor/prefer-dynamic-import -- Only loaded with the lazy formula editor
import type { EditorView } from '@codemirror/view';
import * as stylex from '@stylexjs/stylex';
import { type ComponentProps, useRef, useState } from 'react';
import { type ComputedEdit, closeComputedEditor, deleteComputed } from '@/computed/editing';
import { FormulaInput } from '@/computed/formula-input';
import { type HintSources, useFormulaHints } from '@/computed/hints';
import { draftEntry } from '@/computed/preview';
import { checkTarget, formulaPath, joinTarget } from '@/computed/target';
import { setComputedEntry } from '@/dashboards/computed';
import { type Entry, useDataVersion, useVisibleEntries } from '@/data/data-store';
import { FormulaEntries } from '@/computed/formula-entries';
import { useMobileLayout } from '@/lib/mobile-layout';
import { createPane } from '@doglog/dashboards/panes/layout';
import { getCursorTime } from '@/timeline/timeline';
import type { ComputedEntry } from '@/data/computed-entry';
import type { ComputedCheck } from '@/computed/check';
import { resolveBindings } from '@doglog/dashboards/widgets/bindings';
import { getWidgetType } from '@/widgets/registry';

const styles = stylex.create({
	// The dialog's size, so the graph and entries have room
	frame: {
		height: 'min(44rem, 88dvh)',
	},
	fullscreen: {
		height: '100%',
	},
	split: {
		display: 'grid',
		gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
		gap: spacingVars['--spacing-4'],
		height: '100%',
	},
	stacked: {
		gridTemplateColumns: 'minmax(0, 1fr)',
		gridTemplateRows: 'minmax(0, 1fr) 14rem',
	},
	formula: {
		display: 'flex',
		flexDirection: 'column',
		gap: spacingVars['--spacing-2'],
		minHeight: 0,
	},
	graph: {
		display: 'flex',
		flexDirection: 'column',
		minHeight: 0,
		overflow: 'hidden',
		borderWidth: 1,
		borderStyle: 'solid',
		borderColor: colorVars['--color-border'],
		borderRadius: radiusVars['--radius-container'],
	},
	graphEmpty: {
		margin: 'auto',
		paddingInline: spacingVars['--spacing-4'],
		color: colorVars['--color-text-secondary'],
		fontSize: typeScaleVars['--text-supporting-size'],
		textAlign: 'center',
	},
});

/** The formula input with each step's and the result's value at the cursor, re-rendered on its own as the cursor moves */
function HintedFormulaInput({
	hinted,
	...props
}: Omit<ComponentProps<typeof FormulaInput>, 'hints'> & { hinted: HintSources }) {
	return <FormulaInput {...props} hints={useFormulaHints(hinted)} />;
}

const graphType = getWidgetType('graph')!;
// The graph keeps its state outside the dashboard
const graphPane = createPane();

/** The edited text, checked against the time base's entries */
function useDraft(edit: ComputedEdit) {
	// Samples change in place, which React Compiler can't see
	'use no memo';
	const initial = edit.formula === '' ? '' : joinTarget(edit.name, edit.formula, edit.unit);
	// Starts from the edited entry, the editor is remounted for each edit
	// react-doctor-disable-next-line react-doctor/no-derived-useState
	const [text, setText] = useState(initial);
	// Rechecked as inputs and samples arrive
	useDataVersion();
	const [first] = useVisibleEntries();
	const entries: ReadonlyMap<string, Entry> = first?.map ?? new Map();
	const { target, result } = checkTarget(entries, text);
	return {
		text,
		setText,
		target,
		data: first?.data,
		entries,
		result,
		valid: text.trim() !== '' && result.errors.length === 0,
	};
}

/** A graph of the formula's entries and its result */
function FormulaGraph({
	entries,
	preview,
	inputs,
}: {
	entries: ReadonlyMap<string, Entry>;
	preview: ComputedEntry | undefined;
	inputs: ComputedCheck['inputs'];
}) {
	const names = inputs.flatMap((input) => (input.entry === undefined ? [] : [input.entry]));
	const bindings = resolveBindings(
		graphType,
		[...(preview ? [{ id: 'result', name: preview.name }] : []), ...names.map((name) => ({ id: name, name }))],
		(name) => (name === preview?.name ? preview : entries.get(name)),
	);
	const GraphView = graphType.component;
	return (
		<div {...stylex.props(styles.graph)}>
			{bindings.length > 0 ? (
				<GraphView
					bindings={bindings}
					options={{}}
					setOption={() => undefined}
					layout={graphPane}
					paneId={graphPane.id}
				/>
			) : (
				<p {...stylex.props(styles.graphEmpty)}>Entries in the formula and its result are graphed here.</p>
			)}
		</div>
	);
}

function EditorActions({
	dashboardId,
	saved,
	problem,
	onSave,
}: {
	dashboardId: string;
	saved: string | undefined;
	/** Why it can't be saved */
	problem: string | undefined;
	onSave: () => void;
}) {
	return (
		// Delete is kept apart from Cancel and Save, at the other end
		<HStack gap={2} hAlign="between">
			{saved === undefined ? (
				<span />
			) : (
				<Button
					label="Delete"
					variant="ghost"
					onClick={() => {
						closeComputedEditor();
						deleteComputed(dashboardId, saved);
					}}
				/>
			)}
			<HStack gap={2}>
				<Button label="Cancel" variant="ghost" onClick={closeComputedEditor} />
				<Button label="Save" variant="primary" isDisabled={problem !== undefined} tooltip={problem} onClick={onSave} />
			</HStack>
		</HStack>
	);
}

/**
 * Edit one of the dashboard's computed entries, written as `Name[unit] = formula`, next to a graph of its inputs and
 * result
 */
export function ComputedEditor({ dashboardId, edit }: { dashboardId: string; edit: ComputedEdit }) {
	const mobile = useMobileLayout();
	const { text, setText, target, data, entries, result, valid } = useDraft(edit);
	const { name, unit } = target;
	const formula = target.saved.trim();
	// Problems are marked in the formula, the first also explains why Save is disabled
	const [error] = result.errors;
	const preview = valid && data !== undefined && name !== undefined ? draftEntry(data, name, formula, unit) : undefined;
	const view = useRef<EditorView>(null);

	const save = () => {
		if (valid && name !== undefined) {
			setComputedEntry(dashboardId, name, { formula, unit }, edit.saved);
			closeComputedEditor();
		}
	};
	// Writes the entry where the cursor is
	const pick = (entryName: string) => {
		const editor = view.current;
		if (editor) {
			editor.dispatch(editor.state.replaceSelection(formulaPath(entryName)));
			editor.focus();
		}
	};

	return (
		<Dialog
			isOpen
			onOpenChange={(open) => {
				if (!open) {
					closeComputedEditor();
				}
			}}
			width={1100}
			maxHeight="88dvh"
			variant={mobile ? 'fullscreen' : 'standard'}
			// Clicking outside after typing doesn't throw the formula away
			purpose="form"
		>
			<div {...stylex.props(styles.frame, mobile && styles.fullscreen)}>
				<Layout
					height="fill"
					header={
						<DialogHeader
							title={edit.saved === undefined ? 'New computed entry' : `Edit ${edit.saved}`}
							onOpenChange={closeComputedEditor}
						/>
					}
					content={
						<LayoutContent isScrollable={false}>
							<div {...stylex.props(styles.split, mobile && styles.stacked)}>
								<div {...stylex.props(styles.formula)}>
									<HintedFormulaInput
										label="Computed entry"
										value={text}
										onChange={setText}
										onSave={save}
										onCancel={closeComputedEditor}
										autoFocus
										viewRef={view}
										context={{ data: () => data, entries: () => entries, time: getCursorTime }}
										hinted={{
											data,
											entries,
											name: name ?? '',
											formula: target.formula,
											preview,
											unit: result.unit ?? unit,
										}}
									/>
									<FormulaEntries entries={entries} onPick={pick} />
								</div>
								<FormulaGraph entries={entries} preview={preview} inputs={result.inputs} />
							</div>
						</LayoutContent>
					}
					footer={
						<LayoutFooter>
							<EditorActions
								dashboardId={dashboardId}
								saved={edit.saved}
								problem={valid ? undefined : text.trim() === '' ? "Write the entry's name and formula" : error?.message}
								onSave={save}
							/>
						</LayoutFooter>
					}
				/>
			</div>
		</Dialog>
	);
}
