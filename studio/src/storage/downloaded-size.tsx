import { TextMorph } from '@/components/text-morph';
import { formatSize } from '@/sync/format';

/** How much has downloaded, formatted like the sync and upload rows, and not announced as it counts up */
export function DownloadedSize({ value, max }: { value: number; max: number }) {
	return (
		<span aria-live="off">
			<TextMorph as="span">{formatSize(value)}</TextMorph> of <TextMorph as="span">{formatSize(max)}</TextMorph>
		</span>
	);
}
