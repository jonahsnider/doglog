// Giving a device the team secret with a link, see the team-secret spec
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@/components/dialog';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { desktopCloudLink } from './cloud-link';
import LaptopIcon from 'lucide-react/icons/laptop';
import { PageEmptyState } from '@/components/page-empty-state';
import * as stylex from '@stylexjs/stylex';
import { effects } from '../effects.stylex';
import { useNavigate, useLocation } from '@tanstack/react-router';
import { useSelector } from '@tanstack/react-store';
import type { FunctionReturnType } from 'convex/server';
import { useEffect, useState } from 'react';
import { encode } from 'uqr';
import { CopyField } from '@/components/copy-field';
import type { api } from '../../../cloud/convex/_generated/api.js';
import { linkOrigin } from './deployment';
import { isCurrentSecret, linkSecret, secretLink, teamSecretStore, saveTeamSecret } from './team-secret';

type Team = FunctionReturnType<typeof api.teams.getMine>;

/** Shown where the team's dashboards or storage would be, on a device without the team secret */
export function NeedsSecret({ isAdmin = false }: { isAdmin?: boolean }) {
	return (
		<Banner
			status="warning"
			title="This device is missing your team’s encryption key"
			description={
				<VStack gap={2}>
					{isAdmin && <span>You need the key to turn off encryption or configure remote storage.</span>}
					<span>
						On a device that has the key, open Cloud and choose Add a device. Open the link on this device or scan the
						QR code. You can also ask a teammate for a link.
					</span>
					{isAdmin && (
						<span>
							If no one has the key or a working link, choose Reset end-to-end encryption under Team on the Cloud page.
							This deletes your team’s Cloud dashboards, Cloud robot projects, and storage connection. You can then turn
							off encryption or connect storage.
						</span>
					)}
				</VStack>
			}
		/>
	);
}

const styles = stylex.create({
	qr: { width: 224, height: 224, padding: 12, backgroundColor: effects.qrBackgroundColor, borderRadius: 8 },
});

/** A QR code people scan with a phone's camera */
function QrCode({ value, label }: { value: string; label: string }) {
	const { data, size } = encode(value, { border: 0 });
	const path = data.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : []))).join('');
	return (
		<svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} {...stylex.props(styles.qr)}>
			<path d={path} fill="black" shapeRendering="crispEdges" />
		</svg>
	);
}

/** The Add a device link and its QR code, for any member whose device has the team secret */
export function AddDevice() {
	const stored = useSelector(teamSecretStore);
	const [open, setOpen] = useState(false);
	if (!stored) {
		return null;
	}
	const link = secretLink(linkOrigin, stored.secret);
	return (
		<>
			<HStack>
				<Button label="Add a device" onClick={() => setOpen(true)} />
			</HStack>
			<Dialog isOpen={open} onOpenChange={setOpen} width={440}>
				<VStack gap={4} padding={4}>
					<DialogHeader
						title="Add a device"
						subtitle="Scan this code on the device you’re adding, or open the link there while signed in to your account. It only works for members of your team."
						onOpenChange={setOpen}
						hasDivider={false}
					/>
					<HStack hAlign="center">
						<QrCode value={link} label="QR code of the Add a device link" />
					</HStack>
					<CopyField hideProtocol label="Add a device link" value={link} />
				</VStack>
			</Dialog>
		</>
	);
}

export function OpenCloudLink({ invite, onContinue }: { invite: string | undefined; onContinue: () => void }) {
	const hash = useLocation({ select: (location) => location.hash });
	return (
		<PageEmptyState
			icon={<LaptopIcon />}
			title={invite === undefined ? 'Add this device' : 'Join your team'}
			description={
				invite === undefined
					? 'Choose where to save your team’s encryption key.'
					: 'Where do you want to open your team invite?'
			}
			actions={
				<VStack gap={2}>
					<Button
						label="Open in desktop app"
						variant="primary"
						onClick={() => location.assign(desktopCloudLink(invite, hash))}
					/>
					<Button label="Continue in browser" onClick={onContinue} />
				</VStack>
			}
		/>
	);
}

/**
 * Keeps the team secret from an invite or Add a device link once the account is on the team, then takes it out of the
 * address. A link for another team, or with a secret the team replaced, is ignored.
 */
export function SecretFromLink({ team, invite }: { team: Team; invite: string | undefined }) {
	const navigate = useNavigate();
	const secret = linkSecret(useLocation({ select: (location) => location.hash }));
	const [problem, setProblem] = useState<string>();
	// Joining with the invite comes first, see `JoinTeam`
	const waiting = team === null && invite !== undefined;

	useEffect(() => {
		if (secret === undefined || waiting) {
			return undefined;
		}
		let active = true;
		const keep = async () => {
			const current =
				team !== null && team.secretCheck !== null && (await isCurrentSecret(team.id, secret, team.secretCheck));
			if (!active) {
				return;
			}
			if (current) {
				await saveTeamSecret(team.id, team.epoch, secret);
				if (!active) {
					return;
				}
				setProblem(undefined);
			} else if (team === null) {
				setProblem('This link only works for members of the team it’s from.');
			} else if (team.secretCheck !== null) {
				setProblem('This link is from another team or is out of date. Ask a teammate for a new one.');
			}
			await navigate({ to: '/cloud', search: true, hash: '', replace: true });
		};
		void keep();
		return () => {
			active = false;
		};
	}, [navigate, secret, team, waiting]);

	return problem === undefined ? null : (
		<Banner status="warning" role="alert" title={problem} isDismissable onDismiss={() => setProblem(undefined)} />
	);
}
