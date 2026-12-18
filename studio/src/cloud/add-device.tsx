// Giving a device the team secret with a link, see the team-secret spec's add a device and paste a link
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { TextInput } from '@astryxdesign/core/TextInput';
import * as stylex from '@stylexjs/stylex';
import { useNavigate, useLocation } from '@tanstack/react-router';
import { useSelector } from '@tanstack/react-store';
import type { FunctionReturnType } from 'convex/server';
import { type SubmitEvent, useEffect, useState } from 'react';
import { encode } from 'uqr';
import { CopyField } from '@/components/copy-field';
import type { api } from '../../../cloud/convex/_generated/api.js';
import { iosCloud } from '@/embed/mode';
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
						In an app or browser that has the key, open Cloud and choose Add a device. Copy the link or ask a teammate
						to send you one. Your team’s current invite link also works.
					</span>
					<span>
						{STUDIO_NATIVE || iosCloud
							? 'On this device, open Cloud. Under Team, enter the link in Paste link and choose Open.'
							: 'Open the link in this browser while signed in.'}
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
	qr: { width: 224, height: 224, padding: 12, backgroundColor: 'white', borderRadius: 8 },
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
					<CopyField label="Add a device link" value={link} />
				</VStack>
			</Dialog>
		</>
	);
}

/** The desktop app's field for invite and Add a device links, which open the website */
export function PasteLink() {
	const navigate = useNavigate();
	const [value, setValue] = useState('');
	const [error, setError] = useState<string>();

	function submit(event: SubmitEvent<HTMLFormElement>) {
		event.preventDefault();
		let url: URL | undefined;
		try {
			url = new URL(value.trim());
		} catch {
			url = undefined;
		}
		// react-doctor-disable-next-line react-doctor/url-prefilled-privileged-action -- Opens the invite like its link does, joining still takes a click and Cloud checks the invite
		const invite = url?.searchParams.get('invite') ?? undefined;
		const secret = url && linkSecret(url.hash);
		if (url?.pathname !== '/cloud' || (invite === undefined && secret === undefined)) {
			setError('That isn’t an invite or Add a device link.');
			return;
		}
		setError(undefined);
		setValue('');
		void navigate({ to: '/cloud', search: invite === undefined ? {} : { invite }, hash: url.hash.slice(1) });
	}

	return (
		<form onSubmit={submit}>
			<HStack gap={2} vAlign="end">
				<StackItem size="fill">
					<TextInput
						label="Paste link"
						description="An invite link, or an Add a device link from another device"
						value={value}
						onChange={setValue}
						status={error === undefined ? undefined : { type: 'error', message: error }}
					/>
				</StackItem>
				<Button type="submit" label="Open" isDisabled={value.trim() === ''} />
			</HStack>
		</form>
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
