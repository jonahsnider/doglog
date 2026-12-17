import { Button } from '@astryxdesign/core/Button';
import * as stylex from '@stylexjs/stylex';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Layout, LayoutContent, LayoutFooter, HStack } from '@astryxdesign/core/Layout';
import { TextInput } from '@astryxdesign/core/TextInput';
import { updateSimulatorSettings } from '@/simulator/settings';

const styles = stylex.create({
	gameDataHint: { display: 'block', textWrap: 'balance' },
});

export function GameDataDialog({
	gameData,
	setGameData,
}: {
	gameData: string | undefined;
	setGameData: (value: string | undefined) => void;
}) {
	const close = () => setGameData(undefined);
	return (
		<Dialog isOpen={gameData !== undefined} onOpenChange={close} purpose="form" width={400}>
			<form
				onSubmit={(event) => {
					event.preventDefault();
					if (gameData !== undefined) {
						updateSimulatorSettings({ gameData });
						close();
					}
				}}
			>
				<Layout
					height="auto"
					header={
						<DialogHeader
							title="Game data"
							subtitle={
								<span {...stylex.props(styles.gameDataHint)}>Optional game-specific message from the field.</span>
							}
							onOpenChange={close}
						/>
					}
					content={
						<LayoutContent>
							<TextInput
								label="Game data"
								isLabelHidden
								hasAutoFocus
								width="100%"
								autoComplete="off"
								hasSpellCheck={false}
								value={gameData ?? ''}
								onChange={setGameData}
							/>
						</LayoutContent>
					}
					footer={
						<LayoutFooter>
							<HStack gap={2} hAlign="end">
								<Button label="Cancel" variant="ghost" onClick={close} />
								<Button type="submit" label="Save" variant="primary" />
							</HStack>
						</LayoutFooter>
					}
				/>
			</form>
		</Dialog>
	);
}
