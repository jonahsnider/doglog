// oxlint-disable max-lines -- Every Studio lint rule is kept in one plugin
import { colorsNamed } from 'culori';
import { definePlugin, defineRule, type ESTree } from 'vite-plus/lint/plugins';

const noManualMemo = 'no-manual-memo';
const memoHooks = new Set(['useMemo', 'useCallback']);
// Skip the style name or keyframe offset. Constants have no outer style name.
const stylexBlock =
	'CallExpression[callee.object.name="stylex"][callee.property.name=/^(create|keyframes)$/] > ObjectExpression > Property';
const stylexConstants =
	'CallExpression[callee.object.name="stylex"][callee.property.name="defineConsts"] > ObjectExpression';
const literalColor = /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|(?:ok)?l(?:ab|ch)|color)\(/iu;
const colorProperty = '/(?:[cC]olor|[sS]hadow|^background|^border|^outline|^fill|^stroke|^filter|^mask|^--)/';

function styleLiterals(property: string, checkAllConstants = false) {
	const declaration = `:matches(Property[key.name=${property}], Property[key.value=${property}])`;
	const source = `:matches(${stylexBlock} ${declaration}, ${stylexConstants} > ${checkAllConstants ? 'Property' : declaration})`;
	return `${source} :matches(Literal, TemplateElement):not(BinaryExpression > Literal, MemberExpression > Literal, Property > .key)`;
}

/** Whether `node` runs while a component or hook that React Compiler memoizes renders, unlike ex. in its event handlers */
function isMemoizedRender(node: ESTree.Node) {
	let fn: ESTree.Node | null = node.parent;
	while (
		fn &&
		fn.type !== 'FunctionDeclaration' &&
		fn.type !== 'FunctionExpression' &&
		fn.type !== 'ArrowFunctionExpression'
	) {
		fn = fn.parent;
	}
	if (!fn) {
		return false;
	}
	// Looks through wrappers, ex. `const Row = memo(() => ...)`
	let outer = fn.parent;
	while (outer?.type === 'CallExpression') {
		outer = outer.parent;
	}
	const id = 'id' in fn && fn.id ? fn.id : outer?.type === 'VariableDeclarator' ? outer.id : undefined;
	const renders = id?.type === 'Identifier' && /^(?:use)?[A-Z]/u.test(id.name);
	const uncompiled =
		fn.body?.type === 'BlockStatement' &&
		fn.body.body.some((statement) => statement.type === 'ExpressionStatement' && statement.directive === 'use no memo');
	return renders && !uncompiled;
}

export default definePlugin({
	meta: { name: 'studio' },
	rules: {
		'no-hardcoded-color': defineRule({
			create: (context) => ({
				[styleLiterals(colorProperty, true)](node) {
					const value = node.type === 'TemplateElement' ? node.value.raw : node.type === 'Literal' ? node.value : null;
					if (typeof value !== 'string') {
						return;
					}
					if (
						literalColor.test(value) ||
						value
							.toLowerCase()
							.split(/[\s,()]+/u)
							.some((word) => Object.hasOwn(colorsNamed, word))
					) {
						context.report({ node, message: 'Use a theme color token instead of a hardcoded color.' });
					}
				},
			}),
		}),
		'no-fractional-opacity': defineRule({
			create: (context) => ({
				[styleLiterals('/(?:^opacity|Opacity)$/')](node) {
					const value = node.type === 'TemplateElement' ? node.value.raw : node.type === 'Literal' ? node.value : null;
					if (typeof value !== 'number' && typeof value !== 'string') {
						return;
					}
					const raw = String(value).trim();
					const opacity = raw.endsWith('%') ? Number(raw.slice(0, -1)) / 100 : Number(raw);
					if (opacity > 0 && opacity < 1) {
						context.report({
							node,
							message: 'Use a theme color for text and icons, or a shared effect for dimming and animation.',
						});
					}
				},
			}),
		}),
		'no-negative-inline-padding-offset': defineRule({
			create: (context) => ({
				'CallExpression[callee.object.name="stylex"][callee.property.name="create"] > ObjectExpression > Property > ObjectExpression > Property[key.name=/^(marginInline|margin)$/]'(
					node,
				) {
					if (node.type !== 'Property' || node.parent.type !== 'ObjectExpression') {
						return;
					}
					const padding = node.parent.properties.findLast(
						(prop) =>
							prop.type === 'Property' &&
							prop.key.type === 'Identifier' &&
							['paddingInline', 'padding'].includes(prop.key.name),
					);
					if (padding?.type !== 'Property') {
						return;
					}
					const margin = node.value;
					let offset;
					if (margin.type === 'UnaryExpression' && margin.operator === '-') {
						offset = margin.argument;
					} else if (margin.type === 'TemplateLiteral' && margin.expressions.length === 1) {
						const calc = margin.quasis.map((part) => part.value.raw).join('#');
						if (calc === 'calc(-1 * #)' || calc === 'calc(# * -1)') {
							offset = margin.expressions[0];
						}
					}
					if (offset && context.sourceCode.getText(offset) === context.sourceCode.getText(padding.value)) {
						context.report({
							node,
							message:
								'Negative margins on both sides of a padded control can overlap adjacent buttons. Adjust the gap or offset only one edge.',
						});
					}
				},
			}),
		}),
		'prefer-heading': defineRule({
			create: (context) => ({
				'JSXOpeningElement[name.name=/^h[1-6]$/]'(node) {
					context.report({ node, message: 'Use Heading or Text with a heading tag for compact labels.' });
				},
			}),
		}),
		'prefer-table': defineRule({
			create: (context) => ({
				'JSXOpeningElement[name.name="table"]'(node) {
					context.report({ node, message: 'Use Table for tabular data.' });
				},
			}),
		}),
		'prefer-alert': defineRule({
			create: (context) => ({
				'JSXOpeningElement[name.name=/^(div|span|p)$/] > JSXAttribute[name.name="role"][value.value="alert"]'(node) {
					context.report({ node, message: 'Use Banner for alerts or the field status for validation errors.' });
				},
			}),
		}),
		'prefer-card': defineRule({
			create: (context) => ({
				'CallExpression[callee.object.name="stylex"][callee.property.name="create"] > ObjectExpression > Property > ObjectExpression'(
					node,
				) {
					if (node.type !== 'ObjectExpression') {
						return;
					}
					const tokens = new Map<string, string>();
					for (const prop of node.properties) {
						if (
							prop.type === 'Property' &&
							prop.key.type === 'Identifier' &&
							prop.value.type === 'MemberExpression' &&
							prop.value.property.type === 'Literal'
						) {
							tokens.set(prop.key.name, String(prop.value.property.value));
						}
					}
					if (
						tokens.get('borderRadius') === '--radius-container' &&
						['--color-background-card', '--color-background-surface'].includes(tokens.get('backgroundColor') ?? '') &&
						tokens.get('boxShadow') === '--shadow-low'
					) {
						context.report({ node, message: 'Use Card with low elevation for a raised surface.' });
					}
				},
			}),
		}),
		'prefer-clickable-card': defineRule({
			create: (context) => ({
				'JSXOpeningElement[name.name="Card"] > JSXAttribute[name.name="onClick"]'(node) {
					context.report({ node, message: 'Use ClickableCard so keyboard users can activate the card.' });
				},
			}),
		}),
		'prefer-code': defineRule({
			create: (context) => ({
				'JSXOpeningElement[name.name="code"]'(node) {
					context.report({ node, message: 'Use Code for inline code.' });
				},
				'JSXOpeningElement[name.name="pre"]'(node) {
					context.report({ node, message: 'Use CodeBlock for preformatted text.' });
				},
			}),
		}),
		'prefer-collapsible': defineRule({
			create: (context) => ({
				'JSXOpeningElement[name.name="details"]'(node) {
					context.report({ node, message: 'Use Collapsible for expandable sections.' });
				},
			}),
		}),
		'prefer-form-controls': defineRule({
			create: (context) => ({
				'JSXOpeningElement[name.name="textarea"]'(node) {
					context.report({ node, message: 'Use TextArea for multiline form fields.' });
				},
				'JSXOpeningElement[name.name="select"]'(node) {
					context.report({ node, message: 'Use Selector for a list of choices.' });
				},
				'JSXOpeningElement[name.name="input"] > JSXAttribute[name.name="type"][value.value="checkbox"]'(node) {
					context.report({ node, message: 'Use CheckboxInput for a checkbox.' });
				},
				'JSXOpeningElement[name.name="input"] > JSXAttribute[name.name="type"][value.value="file"]'(node) {
					context.report({ node, message: 'Use FileInput to choose a file.' });
				},
			}),
		}),
		'prefer-dropdown-button': defineRule({
			create: (context) => ({
				'JSXOpeningElement[name.name="DropdownMenu"] > JSXAttribute[name.name="renderTrigger"][value.expression.body.openingElement.name.name=/^(Button|IconButton)$/]'(
					node,
				) {
					context.report({
						node,
						message: "Use DropdownMenu's button prop for a standard trigger. Set isIconOnly for an icon button.",
					});
				},
			}),
		}),
		'prefer-icon-button': defineRule({
			create: (context) => ({
				JSXAttribute(node) {
					const { parent, value } = node;
					if (
						node.name.name !== 'isIconOnly' ||
						parent.type !== 'JSXOpeningElement' ||
						parent.name.type !== 'JSXIdentifier'
					) {
						return;
					}
					if (
						value &&
						!(
							value.type === 'JSXExpressionContainer' &&
							value.expression.type === 'Literal' &&
							value.expression.value === true
						)
					) {
						return;
					}

					let scope = context.sourceCode.getScope(node);
					const name = parent.name.name;
					while (!scope.set.has(name) && scope.upper) {
						scope = scope.upper;
					}
					const binding = scope.set.get(name)?.defs[0];
					if (
						binding?.node.type === 'ImportSpecifier' &&
						binding.node.imported.type === 'Identifier' &&
						binding.node.imported.name === 'Button' &&
						binding.parent?.type === 'ImportDeclaration' &&
						binding.parent.source.value === '@astryxdesign/core/Button'
					) {
						context.report({
							node,
							message: 'Use IconButton from @astryxdesign/core/IconButton for dedicated icon-only buttons.',
						});
					}
				},
			}),
		}),
		// React Compiler calls a function without arguments once per mount, unless it's a hook, so a component that reads
		// changing state through one never sees it change
		'no-getter-in-render': defineRule({
			create: (context) => ({
				'CallExpression[arguments.length=0][callee.type="Identifier"][callee.name=/^get[A-Z]/]'(
					node: ESTree.CallExpression,
				) {
					if (isMemoizedRender(node)) {
						context.report({
							node,
							message:
								'React Compiler only calls this once per mount, so later changes are missed. Read it with a hook that subscribes to it.',
						});
					}
				},
			}),
		}),
		// Samples change in place, so rendering again isn't enough for React Compiler to read them again
		'no-ignored-data-version': defineRule({
			create: (context) => ({
				'ExpressionStatement > CallExpression[callee.name="useDataVersion"]'(node: ESTree.CallExpression) {
					if (isMemoizedRender(node)) {
						context.report({
							node,
							message:
								"React Compiler keeps values read from samples until their inputs change. Pass the data version to what reads them, or add 'use no memo'.",
						});
					}
				},
			}),
		}),
		// React Compiler memoizes most values and functions on its own, so a useMemo() or useCallback() has to say why
		// it's still needed
		[noManualMemo]: defineRule({
			create: (context) => ({
				CallExpression(node) {
					if (node.callee.type === 'Identifier' && memoHooks.has(node.callee.name)) {
						context.report({
							node: node.callee,
							message: `React Compiler memoizes values and functions itself. If it can't here, keep ${node.callee.name}() with \`// oxlint-disable-next-line studio/${noManualMemo} -- <why>\`.`,
						});
					}
				},
				Program() {
					for (const directive of context.sourceCode.getDisableDirectives().directives) {
						if (directive.value.includes(`studio/${noManualMemo}`) && directive.justification.trim() === '') {
							context.report({
								node: directive.node,
								message: `Explain after \`--\` why React Compiler can't memoize this on its own.`,
							});
						}
					}
				},
			}),
		}),
	},
});
