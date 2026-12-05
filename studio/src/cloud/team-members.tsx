import { ListItem } from '@astryxdesign/core/List';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Text } from '@astryxdesign/core/Text';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import * as stylex from '@stylexjs/stylex';
import { useMutation, useQuery } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { useState } from 'react';
import { AppActionMenu, type MenuAction } from '@/components/app-context-menu';
import { SettingsGroup } from '@/components/settings-group';
import { api } from '../../../cloud/convex/_generated/api.js';
import { ConfirmCloudDialog } from './confirm-cloud-action';

type Roster = NonNullable<FunctionReturnType<typeof api.teams.listMembers>>;

const styles = stylex.create({
	// Sits on the text's line, so a placeholder row is as tall as a loaded one
	line: { display: 'inline-block', verticalAlign: 'middle' },
});

const placeholderWidths = ['9em', '7em', '11em'];

/** Reserves `memberCount` rows while the roster loads, and scrolls past a few rows, so the page below doesn't move */
export function TeamMembers({ memberCount }: { memberCount: number }) {
	const roster = useQuery(api.teams.listMembers);
	if (roster === null) {
		return null;
	}
	return (
		// Cuts the 7th row in half, so it's clear the list scrolls
		<SettingsGroup title="Team members" maxHeight="26.5rem">
			{roster === undefined
				? Array.from({ length: memberCount }, (_, index) => (
						<ListItem
							key={index}
							label={
								<>
									{index === 0 && <VisuallyHidden role="status">Loading team members…</VisuallyHidden>}
									<Skeleton
										width={placeholderWidths[index % placeholderWidths.length]}
										height="1em"
										radius={1}
										index={index}
										xstyle={styles.line}
									/>
								</>
							}
							description={<Skeleton width="4em" height="1em" radius={1} index={index} xstyle={styles.line} />}
						/>
					))
				: roster.members.map((member) => (
						<ListItem
							key={member.id}
							label={
								<>
									{member.displayName ?? 'Unnamed account'}
									{member.isYou && <Text color="secondary"> (you)</Text>}
								</>
							}
							description={member.role === 'admin' ? 'Admin' : 'Member'}
							endContent={<MemberOptions roster={roster} member={member} />}
						/>
					))}
		</SettingsGroup>
	);
}

/** What removing a member does, see the log-storage spec's removed members keep credentials */
function removeDescription(hasStorage: boolean): string {
	const description = 'They’ll lose access to the team’s Cloud dashboards.';
	return hasStorage
		? `${description} They may still be able to reach the team’s storage until you replace its credentials in Storage below.`
		: description;
}

function MemberOptions({ roster, member }: { roster: Roster; member: Roster['members'][number] }) {
	const promote = useMutation(api.teams.promote);
	const demote = useMutation(api.teams.demote);
	const removeMember = useMutation(api.teams.removeMember);
	const [confirming, setConfirming] = useState<'promote' | 'demote' | 'remove'>();
	const hasStorage = (useQuery(api.storage.get) ?? null) !== null;

	const name = member.displayName ?? 'Unnamed account';
	const items: MenuAction[] = [];
	if (member.role === 'admin' ? roster.canDemote : roster.canPromote) {
		items.push(
			member.role === 'admin'
				? { label: member.isYou ? 'Step down' : 'Remove admin rights', onSelect: () => setConfirming('demote') }
				: { label: 'Make admin', onSelect: () => setConfirming('promote') },
		);
	}
	if (roster.canRemove && !member.isYou) {
		items.push({ label: 'Remove from team', onSelect: () => setConfirming('remove') });
	}
	if (items.length === 0) {
		return null;
	}

	// One dialog per action, so the text doesn't change as the dialog closes after the role changes
	return (
		<>
			<AppActionMenu label="Member options" accessibleLabel={`Options for ${name}`} items={() => items} />
			<ConfirmCloudDialog
				open={confirming === 'promote'}
				onOpenChange={() => setConfirming(undefined)}
				label="Make admin"
				title={`Make ${name} a team admin?`}
				description="Admins can manage team members, invite links, and linked robots."
				failureMessage="Couldn’t change the team role. Try again."
				onConfirm={() => promote({ membershipId: member.id })}
			/>
			<ConfirmCloudDialog
				open={confirming === 'demote'}
				onOpenChange={() => setConfirming(undefined)}
				label={member.isYou ? 'Step down' : 'Remove admin rights'}
				title={member.isYou ? 'Step down as team admin?' : `Remove admin rights from ${name}?`}
				description={
					member.isYou
						? 'You’ll stay on the team, but your invite link will stop working.'
						: 'They’ll stay on the team, but their invite link will stop working.'
				}
				failureMessage="Couldn’t change the team role. Try again."
				onConfirm={() => demote({ membershipId: member.id })}
			/>
			<ConfirmCloudDialog
				open={confirming === 'remove'}
				onOpenChange={() => setConfirming(undefined)}
				label="Remove"
				title={`Remove ${name} from the team?`}
				description={removeDescription(hasStorage)}
				failureMessage="Couldn’t remove the member. Try again."
				destructive
				onConfirm={() => removeMember({ membershipId: member.id })}
			/>
		</>
	);
}
