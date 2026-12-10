// The Robot editor's inspector section for the nodes a part moves, and the nodes inside them it leaves out
import { Button } from '@astryxdesign/core/Button';
import type { EditorModel } from '@/robot-editor/editor-model';
import { editRobot, selectionAtom } from '@/robot-editor/editor-state';
import { InspectorNote, InspectorSection } from '@/robot-editor/inspector-fields';
import { removeFromPart } from '@/robot-editor/node-actions';
import { setPartExclusions, setPartNodes } from '@/robot-editor/part-edits';
import { type NodeReference, referencesOf } from '@doglog/dashboards/three/node-tree';
import type { NamedPartJson } from '@doglog/dashboards/three/project-schema';

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

/** The nodes a part moves, with buttons to remove ones that are selected or missing, and to add back excluded ones */
export function PartNodes({
	model,
	part,
	claimed,
	excluded,
	missing,
	selection,
}: {
	model: EditorModel | undefined;
	part: NamedPartJson;
	claimed: readonly number[];
	/** The nodes found in the model it excludes */
	excluded: readonly number[];
	/** Its references to nodes that aren't in the model, in its `nodes` or `exclude` */
	missing: readonly NodeReference[];
	selection: readonly number[];
}) {
	const { name } = part;
	const claimedSet = new Set(claimed);
	const removable = new Set(selection.filter((node) => claimedSet.has(node)));
	// The references are made again from the part's trees, so they're compared by what they name
	const gone = new Set(missing.map((reference) => JSON.stringify(reference)));
	const isGone = (reference: NodeReference) => gone.has(JSON.stringify(reference));
	const missingExclusions = referencesOf(part.exclude).filter((reference) => isGone(reference));
	const found = (tree: NamedPartJson['nodes']) => referencesOf(tree).filter((reference) => !isGone(reference));
	const one = missing.length === 1;
	const inside = claimed.length === 1 ? 'it' : 'them';
	const except = excluded.length === 0 ? '' : `, except ${count(excluded.length, 'node')}`;
	const summary = `Moves ${count(claimed.length, 'node')} and everything inside ${inside}${except}.`;
	return (
		<InspectorSection title="Nodes">
			<InspectorNote>{summary}</InspectorNote>
			{missing.length > 0 && (
				<>
					<InspectorNote>
						{missing.map((reference) => reference.at(-1)!.name).join(', ')} {one ? "isn't" : "aren't"} in the model
						anymore. Remove {one ? 'it' : 'them'}, then select the nodes to move and add them to {name}.
					</InspectorNote>
					<Button
						label={one ? 'Remove missing node' : 'Remove missing nodes'}
						size="sm"
						onClick={() =>
							editRobot((json) =>
								setPartExclusions(setPartNodes(json, name, found(part.nodes)), name, found(part.exclude)),
							)
						}
					/>
				</>
			)}
			{model && removable.size > 0 && removable.size < claimed.length && (
				<Button
					label={`Remove ${count(removable.size, 'selected node')}`}
					size="sm"
					onClick={() => {
						removeFromPart(model, name, [...removable]);
						selectionAtom.set({ nodes: claimed.filter((node) => !removable.has(node)), part: name });
					}}
				/>
			)}
			{excluded.length > 0 && (
				<Button
					label={`Add back ${count(excluded.length, 'excluded node')}`}
					size="sm"
					onClick={() => editRobot((json) => setPartExclusions(json, name, missingExclusions))}
				/>
			)}
		</InspectorSection>
	);
}
