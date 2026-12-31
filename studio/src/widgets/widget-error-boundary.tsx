import { Button } from '@astryxdesign/core/Button';
import TriangleAlertIcon from 'lucide-react/icons/triangle-exclamation-point';
import { Component, type ReactNode } from 'react';
import { WidgetEmpty } from '@/widgets/widget-empty';

type ErrorBoundaryState = { failed: boolean; resetKey: unknown };

/** Shows a fallback until the user tries again or `resetKey` changes */
export class WidgetErrorBoundary extends Component<{ resetKey: unknown; children: ReactNode }, ErrorBoundaryState> {
	override state: ErrorBoundaryState = { failed: false, resetKey: this.props.resetKey };

	static getDerivedStateFromError(): Partial<ErrorBoundaryState> {
		return { failed: true };
	}

	static getDerivedStateFromProps(props: { resetKey: unknown }, state: ErrorBoundaryState): ErrorBoundaryState | null {
		return props.resetKey === state.resetKey ? null : { failed: false, resetKey: props.resetKey };
	}

	override render() {
		if (!this.state.failed) {
			return this.props.children;
		}
		return (
			<WidgetEmpty icon={<TriangleAlertIcon />} title="Couldn’t display this widget">
				<Button label="Try again" onClick={() => this.setState({ failed: false })} />
			</WidgetEmpty>
		);
	}
}
