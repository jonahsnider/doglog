import { Code } from '@astryxdesign/core/Code';
import { Button } from '@astryxdesign/core/Button';
import { Dialog } from '@/components/dialog';
import { HStack, Layout, LayoutContent, LayoutFooter, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { useSelector } from '@tanstack/react-store';
import TriangleAlertIcon from 'lucide-react/icons/triangle-alert';
import { hootNoticeOpen } from '@/components/hoot-notice-handle';
import { hootNotice } from '@/data/hoot';

export function HootNotice() {
	const open = useSelector(hootNoticeOpen);
	return (
		<Dialog
			isOpen={open}
			onOpenChange={(value) => hootNoticeOpen.set(value)}
			purpose="form"
			width={700}
			aria-label={hootNotice.title}
		>
			<Layout
				height="auto"
				padding={6}
				content={
					<LayoutContent>
						<VStack gap={4}>
							<HStack gap={3} hAlign="between" vAlign="center">
								<Text as="h2" size="3xl" weight="semibold" tabIndex={-1} style={{ outline: 'none' }}>
									<Code size="inherit">.hoot</Code> support removed
								</Text>
								<TriangleAlertIcon color="var(--color-icon-error)" size={48} style={{ flexShrink: 0 }} />
							</HStack>
							<Text as="p" size="lg">
								CTRE asked me in writing to remove <Code size="inherit">.hoot</Code> file support from DogLog Studio.
								CTRE has said that Studio&apos;s implementation is not in line with their EULA. To view your logs in
								Studio, use CTRE&apos;s <Code size="inherit">owlet</Code> CLI to convert{' '}
								<Code size="inherit">.hoot</Code> files to <Code size="inherit">.wpilog</Code> first.
							</Text>
						</VStack>
					</LayoutContent>
				}
				footer={
					<LayoutFooter>
						<HStack hAlign="between" vAlign="center">
							<Button label="Okay" onClick={() => hootNoticeOpen.set(false)} />
							<Button variant="primary" label="Learn more" href={hootNotice.url} target="_blank" rel="noreferrer" />
						</HStack>
					</LayoutFooter>
				}
			/>
		</Dialog>
	);
}
