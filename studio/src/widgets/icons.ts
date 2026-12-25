import SlidersHorizontalIcon from 'lucide-react/icons/sliders-horizontal';
import BotIcon from 'lucide-react/icons/bot';
import CameraIcon from 'lucide-react/icons/camera';
import ChartColumnIcon from 'lucide-react/icons/chart-column';
import ChartLineIcon from 'lucide-react/icons/chart-line';
import ClapperboardIcon from 'lucide-react/icons/clapperboard';
import Gamepad2Icon from 'lucide-react/icons/gamepad-2';
import NotebookPenIcon from 'lucide-react/icons/notebook-pen';
import PaletteIcon from 'lucide-react/icons/palette';
import TableIcon from 'lucide-react/icons/table';
import TerminalIcon from 'lucide-react/icons/terminal';
import TypeIcon from 'lucide-react/icons/type';
import type { ComponentType, SVGProps } from 'react';
import CompetitionFieldIcon from '@/widgets/field/competition-field.svg?react';
import SwerveDriveIcon from '@/widgets/swerve/swerve-drive.svg?react';
import type { WidgetTypeId } from '@doglog/dashboards/widgets/widget-info';

export { default as ListPlusIcon } from 'lucide-react/icons/list-plus';
export { default as LayoutDashboardIcon } from 'lucide-react/icons/layout-dashboard';

/** Each widget type's icon, a Lucide icon or a single color SVG imported with `?react`. */
export const widgetIcons: Record<WidgetTypeId, ComponentType<SVGProps<SVGSVGElement>>> = {
	graph: ChartLineIcon,
	value: TypeIcon,
	histogram: ChartColumnIcon,
	field: CompetitionFieldIcon,
	robot: BotIcon,
	table: TableIcon,
	console: TerminalIcon,
	swerve: SwerveDriveIcon,
	controller: Gamepad2Icon,
	tuning: SlidersHorizontalIcon,
	notepad: NotebookPenIcon,
	video: ClapperboardIcon,
	camera: CameraIcon,
	leds: PaletteIcon,
};
