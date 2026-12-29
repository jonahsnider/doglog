import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useMutation, useQuery } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { ConvexError } from 'convex/values';
import { useEffect, useState, useTransition } from 'react';
import { api } from '../../../cloud/convex/_generated/api.js';
import { iosCloud } from '@/embed/mode';
import { browserSignInUrl, takeTeamResult, teamProofKey } from './cloud-link';
import { authorizeTeamInBrowser } from './desktop-sign-in';
import { CreateTeam } from './create-team';
import { SsoSettings, type Setup, type Tested } from './sso-settings';
import { BrowserSignInStatus } from './browser-sign-in-status';

function failure(cause: unknown) {
	return cause instanceof ConvexError && typeof cause.data === 'string'
		? cause.data
		: 'Couldn’t verify your team membership. Try again.';
}

function useAuthorization() {
	const enable = useMutation(api.sso.enable);
	const [tested, setTested] = useState<Tested>();
	const start = useMutation(api.sso.start);
	const complete = useMutation(api.sso.complete);
	const [error, setError] = useState<string>();
	const [pending, begin] = useTransition();

	useEffect(() => {
		const result = takeTeamResult();
		if (result) {
			begin(async () => {
				if (!result.code) {
					setError('SSO verification failed. Check the provider settings and try again.');
					return;
				}
				try {
					setTested((await complete(result)) ?? undefined);
				} catch (cause) {
					setError(failure(cause));
				}
			});
		}
	}, [complete]);

	async function authorize(number: string, setup?: Setup) {
		const request = (redirectTo: string) => start({ number, redirectTo, setup });
		setError(undefined);

		try {
			if (STUDIO_NATIVE || iosCloud) {
				const result = await authorizeTeamInBrowser(request);
				if (result) {
					setTested((await complete(result)) ?? undefined);
				}
			} else {
				const { redirect, proof } = await request(browserSignInUrl(new URL(location.href)));
				sessionStorage.setItem(teamProofKey, proof);
				location.assign(redirect);
			}
		} catch (cause) {
			setError(failure(cause));
		}
	}

	function reset() {
		setTested(undefined);
		setError(undefined);
	}
	function save({ flowId }: Tested) {
		begin(async () => {
			try {
				await enable({ flowId });
				reset();
			} catch (cause) {
				setError(failure(cause));
			}
		});
	}
	return {
		tested,
		save,
		reset,
		pending,
		error,
		start: (number: string, setup?: Setup) => begin(() => authorize(number, setup)),
	};
}

export function TeamSso({ team }: { team: FunctionReturnType<typeof api.teams.getMine> }) {
	const settings = useQuery(api.sso.settings, team ? {} : 'skip');
	const auth = useAuthorization();
	if (team && !settings) {
		return null;
	}
	const enabled = typeof settings?.issuer === 'string';
	return (
		<VStack gap={3}>
			{team && settings && (
				<>
					<Heading level={4}>Single sign-on</Heading>
					<SsoSettings
						key={settings.admin?.revision ?? 'member'}
						teamId={team.id}
						settings={settings}
						tested={auth.tested}
						error={auth.error}
						onSave={auth.save}
						onTest={(setup) => auth.start(settings.number, setup)}
						onCancel={auth.reset}
						pending={auth.pending}
					/>
				</>
			)}
			{team?.sso === true ? (
				<Text color="secondary">Your team manages this membership through SSO.</Text>
			) : team?.role === 'admin' ? (
				enabled && (
					<VStack gap={2}>
						<HStack>
							<Button label="Switch membership to SSO" isDisabled />
						</HStack>
						<Text color="secondary">Step down as an admin before switching to SSO.</Text>
					</VStack>
				)
			) : (
				(!team || enabled) && <JoinSso configured={settings?.number} auth={auth} />
			)}
			{!settings?.admin && <MembershipStatus auth={auth} />}
		</VStack>
	);
}

function MembershipStatus({ auth }: { auth: ReturnType<typeof useAuthorization> }) {
	return (
		<>
			{auth.error !== undefined && <Banner status="error" role="alert" title={auth.error} />}
			{auth.pending && <BrowserSignInStatus message="Verify your team membership in your browser." />}
		</>
	);
}

function JoinSso({ configured, auth }: { configured: string | undefined; auth: ReturnType<typeof useAuthorization> }) {
	const [number, setNumber] = useState('');
	const [expanded, setExpanded] = useState(false);
	const joining = configured === undefined;
	const { pending } = auth;
	return (
		<>
			{joining && (
				<div hidden={expanded}>
					<CreateTeam />
				</div>
			)}
			<VStack gap={3}>
				{expanded ? (
					<form
						onSubmit={(event) => {
							event.preventDefault();
							auth.start(configured ?? number.trim());
						}}
					>
						<FormLayout>
							{joining ? (
								<TextInput
									label="SSO code"
									description="Enter the code your team admin shared with you."
									value={number}
									onChange={setNumber}
									autoComplete="off"
									hasSpellCheck={false}
									isRequired
									isDisabled={pending}
								/>
							) : null}
							<Text color="secondary">
								Your membership ends if your team revokes SSO access. You’ll keep your personal Cloud account.
							</Text>
							<HStack gap={2} wrap="wrap">
								<Button type="submit" label="Continue with SSO" variant="primary" isLoading={pending} />
								<Button
									label="Cancel"
									isDisabled={pending}
									onClick={() => {
										setExpanded(false);
										auth.reset();
									}}
								/>
							</HStack>
						</FormLayout>
					</form>
				) : (
					<HStack>
						<Button
							label={joining ? 'Join a team with SSO' : 'Switch membership to SSO'}
							isLoading={pending}
							onClick={() => setExpanded(true)}
						/>
					</HStack>
				)}
			</VStack>
		</>
	);
}
