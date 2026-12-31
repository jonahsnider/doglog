type Direction = 'row' | 'column';
type Binding = {
	entry: string;
	role?: string | undefined;
	color?: number | undefined;
	hidden?: boolean | undefined;
	ghost?: boolean | undefined;
};
type Widget = { type: string; options?: Record<string, string | null | undefined> | undefined };
type NewBinding = Binding & { robot?: string | undefined; connectedFrom?: readonly number[] | undefined };
type NewWidget = Widget & { bindings?: readonly NewBinding[] | undefined };

export type DashboardLayout = { size?: number | undefined } & (
	| { kind: 'pane'; widget?: NewWidget | undefined }
	| { kind: 'split'; direction: Direction; children: readonly DashboardLayout[] }
);

export type DashboardRequest =
	| { action: 'get' }
	| { action: 'create'; name?: string | undefined; layout?: DashboardLayout | undefined }
	| { action: 'add'; paneId: string; direction?: Direction | undefined; widget?: NewWidget | undefined }
	| { action: 'update'; paneId: string; widget?: Widget | null | undefined; size?: number | undefined }
	| { action: 'move'; paneId: string; targetPaneId: string; side: 'left' | 'right' | 'top' | 'bottom' }
	| { action: 'focus' | 'close'; paneId: string }
	| { action: 'bind'; paneId: string; bindings: readonly Binding[] }
	| { action: 'unbind'; bindingId: string };

type Problems = { problems?: readonly string[] | undefined };
type SavedBinding = Binding &
	Problems & { id: string; robot?: string | undefined; connectedFrom?: readonly string[] | undefined };
type SavedWidget = Problems & {
	type: string;
	options?: Record<string, string> | undefined;
	bindings?: readonly SavedBinding[] | undefined;
};
type DashboardNode = { id: string; size?: number | undefined } & (
	| { kind: 'pane'; widget: SavedWidget | null }
	| { kind: 'split'; direction: Direction; children: readonly DashboardNode[] }
);

export type Dashboard = Problems & {
	id: string;
	name: string;
	locked: boolean;
	shared: boolean;
	focusedPaneId: string;
	layout: DashboardNode;
};
export type DashboardReply = { dashboard: Dashboard } | { error: string };
