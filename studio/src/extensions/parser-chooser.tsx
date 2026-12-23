import { AnimatePresence } from 'motion/react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@/components/dialog';
import { HStack, Layout, LayoutContent, LayoutFooter, VStack } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { useSelector } from '@tanstack/react-store';
import { queue } from './choose-parser';

export function ParserChooser() {
	const request = useSelector(queue, (items) => items[0]);
	return <AnimatePresence>{request && <RequestDialog request={request} />}</AnimatePresence>;
}

function RequestDialog({ request }: { request: ReturnType<typeof queue.get>[number] }) {
	const { fileName, choices, error, finish } = request;
	const changeOpen = (open: boolean) => {
		if (!open) {
			finish();
		}
	};
	return (
		<Dialog isOpen onOpenChange={changeOpen} purpose="form" width={448}>
			<Layout
				height="auto"
				header={
					<DialogHeader
						title={error === undefined ? 'Choose a log parser' : 'Choose another log parser'}
						subtitle={fileName}
						onOpenChange={changeOpen}
					/>
				}
				content={
					<LayoutContent>
						<VStack gap={3}>
							{error !== undefined && <Banner status="error" role="alert" title={error} />}
							<List>
								{choices.map(({ name, extension }, index) => (
									<ListItem
										// oxlint-disable-next-line react/no-array-index-key -- Names can repeat and choices stay in their original order.
										key={index}
										label={name}
										description={extension === undefined ? 'Built-in' : `From ${extension}`}
										onClick={() => finish(index)}
									/>
								))}
							</List>
						</VStack>
					</LayoutContent>
				}
				footer={
					<LayoutFooter>
						<HStack hAlign="end">
							<Button label="Cancel" variant="ghost" onClick={() => finish()} />
						</HStack>
					</LayoutFooter>
				}
			/>
		</Dialog>
	);
}
