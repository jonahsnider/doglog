// Steps for creating a bucket for the team's storage, see the log-storage spec's set up storage
import { corsRules, gcsCorsRuleJson } from '@/storage/client';
import { type S3Provider, presetEndpoint } from '@/storage/connection';

/** One step of creating a bucket, with a command to copy when a CLI can do it */
export interface SetupStep {
	title: string;
	description: string;
	command?: string;
}

const s3CorsConfiguration = JSON.stringify({ CORSRules: corsRules });
// Wrangler takes R2's own format, with lowercase keys nested under `allowed`
const r2CorsConfiguration = JSON.stringify({
	rules: corsRules.map(({ AllowedOrigins, AllowedMethods, AllowedHeaders, ExposeHeaders, MaxAgeSeconds }) => ({
		allowed: { origins: AllowedOrigins, methods: AllowedMethods, headers: AllowedHeaders },
		exposeHeaders: ExposeHeaders,
		maxAgeSeconds: MaxAgeSeconds,
	})),
});

const shellQuote = (value: string) => `'${value.replaceAll("'", "'\"'\"'")}'`;

/** The CLIs only read the rule from a file, and gcloud's worker processes can read stdin but not `<(...)` */
export function gcloudCorsCommand(bucket: string) {
	return `printf '%s\\n' '${gcsCorsRuleJson}' | gcloud storage buckets update ${shellQuote(`gs://${bucket}`)} --cors-file=/dev/stdin`;
}

const corsStep = (command: string): SetupStep => ({
	title: 'Allow browser access',
	description: 'Add the CORS rule Studio’s website needs to reach the bucket.',
	command,
});

/**
 * Steps to create a private bucket, allow browser access, and create a key for it, or nothing until the bucket name
 * and any region are filled in. The commands run under the admin's own CLI login, not the key they enter in Studio.
 */
export function bucketSetup(
	provider: Exclude<S3Provider, 'other'>,
	name: string,
	region: string,
): SetupStep[] | undefined {
	const bucket = name.trim();
	if (!/^[a-z0-9][a-z0-9._-]+[a-z0-9]$/iu.test(bucket)) {
		return undefined;
	}
	switch (provider) {
		case 'r2':
			return [
				{
					title: 'Create the bucket',
					description: 'Wrangler signs you in to Cloudflare, and asks which account to use if you have several.',
					command: `npx wrangler r2 bucket create ${bucket}`,
				},
				corsStep(
					`printf '%s\\n' '${r2CorsConfiguration}' | npx wrangler r2 bucket cors set ${bucket} --file /dev/stdin --force`,
				),
				{
					title: 'Create a key',
					description:
						'In R2’s Manage API tokens, create a token for this bucket only. Choose Object Read Only to view logs or Object Read & Write to upload and manage them. Enter the account ID above and the keys below.',
				},
			];
		case 'gcs':
			return [
				{
					title: 'Create the bucket',
					description: 'Sign in with gcloud auth login and choose the project with gcloud config set project first.',
					command: `gcloud storage buckets create gs://${bucket} --uniform-bucket-level-access --public-access-prevention`,
				},
				corsStep(gcloudCorsCommand(bucket)),
				{
					title: 'Create a key',
					description:
						'Give a service account access to this bucket, then create an HMAC key for it in Cloud Storage’s Settings, under Interoperability. Enter it below.',
				},
			];
		default:
			break;
	}
	const preset = presetEndpoint(provider, region);
	if (!/^[a-z][a-z0-9-]*-\d+$/u.test(preset.region)) {
		return undefined;
	}
	if (provider === 'aws') {
		const options = `--region ${preset.region}`;
		return [
			{
				title: 'Create the bucket',
				description: 'Sign in to the AWS CLI with permission to create buckets and change their settings first.',
				command: `aws s3 mb s3://${bucket} ${options}`,
			},
			corsStep(
				`aws s3api put-bucket-cors --bucket ${bucket} ${options} \\\n  --cors-configuration '${s3CorsConfiguration}'`,
			),
			{
				title: 'Create a key',
				description:
					'Give an IAM user permission to list and read objects in this bucket only. Add write and delete permissions to upload and manage files. Create an access key under Security credentials.',
			},
		];
	}
	// B2 has no CLI login, so the AWS CLI uses a separate profile with a key that can create buckets
	const options = `--profile doglog-b2 --endpoint-url ${preset.endpoint} --region ${preset.region}`;
	return [
		{
			title: 'Sign in',
			description:
				'Create an application key with access to all buckets in Backblaze’s Application Keys, then enter its key ID and application key here.',
			command: 'aws configure --profile doglog-b2',
		},
		{
			title: 'Create the bucket',
			description: 'Create a private bucket.',
			command: `aws s3 mb s3://${bucket} ${options}`,
		},
		corsStep(
			`aws s3api put-bucket-cors --bucket ${bucket} ${options} \\\n  --cors-configuration '${s3CorsConfiguration}'`,
		),
		{
			title: 'Create a key',
			description:
				'Create a second application key for this bucket only. Choose read-only access to view logs or read and write access to upload and manage them. Enter the second key below, then delete the first.',
		},
	];
}
