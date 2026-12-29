import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useMutation, useQuery } from 'convex/react';
import { ConvexError } from 'convex/values';
import { useEffect, useState, useTransition } from 'react';
import { api } from '../../../cloud/convex/_generated/api.js';
import { iosCloud } from '@/embed/mode';
import { browserSignInUrl, takeTeamResult, teamProofKey } from './cloud-link';
import { authorizeTeamInBrowser } from './desktop-sign-in';
import { CreateTeam } from './create-team';
import { BrowserSignInStatus } from './browser-sign-in-status';

function failure(cause: unknown) {
	return cause instanceof ConvexError && typeof cause.data === 'string'
		? cause.data
		: 'Couldn’t verify your team membership. Try again.';
}

export function TeamSso({ joining = false, managed = false }: { joining?: boolean; managed?: boolean }) {
	const configured = useQuery(api.sso.teamNumber, joining || managed ? 'skip' : {});
	const start = useMutation(api.sso.start);
	const complete = useMutation(api.sso.complete);
	const [number, setNumber] = useState('');
	const [expanded, setExpanded] = useState(false);
	const [error, setError] = useState<string>();
	const [pending, begin] = useTransition();

	useEffect(() => {
		const result = takeTeamResult();
		if (result) {
			begin(async () => {
				if (!result.code) {
					setError('Your team couldn’t verify your membership. Try again.');
					return;
				}
				try {
					await complete(result);
				} catch (cause) {
					setError(failure(cause));
				}
			});
		}
	}, [complete]);

	const request = (redirectTo: string) => start({ number: configured ?? number, redirectTo });
	async function authorize() {
		setError(undefined);

		try {
			if (STUDIO_NATIVE || iosCloud) {
				const result = await authorizeTeamInBrowser(request);
				if (result) {
					await complete(result);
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

	if (managed) {
		return <Text color="secondary">Your team manages this membership through SSO.</Text>;
	}
	if (!joining && (configured === null || configured === undefined)) {
		return null;
	}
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
							begin(authorize);
						}}
					>
						<FormLayout>
							{joining ? (
								<TextInput
									label="Team number"
									value={number}
									onChange={(value) => setNumber(value.replaceAll(/\D/gu, '').slice(0, 8))}
									inputMode="numeric"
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
										setError(undefined);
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
				{error !== undefined && <Banner status="error" role="alert" title={error} />}
				{pending && <BrowserSignInStatus message="Verify your team membership in your browser." />}
			</VStack>
		</>
	);
}
