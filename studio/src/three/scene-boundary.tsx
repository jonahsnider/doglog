import { Button } from '@astryxdesign/core/Button';
import TriangleAlertIcon from 'lucide-react/icons/triangle-alert';
import { Component, type ReactNode } from 'react';
import { PageEmptyState } from '@/components/page-empty-state';

/** A browser can refuse a WebGL context even when it supports 3D. Keep the rest of the page usable. */
export class SceneBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
	override state = { failed: false };

	static getDerivedStateFromError(error: unknown) {
		if (!(error instanceof Error && error.message.includes('Error creating WebGL context'))) {
			throw error;
		}
		return { failed: true };
	}

	override render() {
		if (!this.state.failed) {
			return this.props.children;
		}
		return (
			<PageEmptyState
				icon={<TriangleAlertIcon />}
				title="Couldn’t start the 3D view"
				description="Check that hardware acceleration is enabled."
				actions={<Button label="Try again" onClick={() => this.setState({ failed: false })} />}
			/>
		);
	}
}
