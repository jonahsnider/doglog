import { HStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import * as stylex from '@stylexjs/stylex';
import { runMatchCode, runName } from '@/sync/format';
import type { Run } from '@/sync/runs';

const styles = stylex.create({
	code: { minWidth: '4.7ch', flexShrink: 0, textAlign: 'end', fontVariantNumeric: 'tabular-nums' },
});

export function RunLabel({ run }: { run: Run }) {
	const code = runMatchCode(run);
	if (code === undefined) {
		return runName(run);
	}
	return (
		<HStack as="span" gap={1.5} vAlign="center">
			<Text as="span" type="inherit" weight="medium" xstyle={styles.code}>
				{code}
			</Text>
			{run.event !== undefined && (
				<Text as="span" type="supporting" color="secondary">
					{run.event}
				</Text>
			)}
		</HStack>
	);
}
