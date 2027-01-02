import { defineConfig } from 'vite-plus';

const generated = ['convex/_generated/'];

export default defineConfig({
	lint: {
		ignorePatterns: [...generated, 'worker/'],
		overrides: [
			{
				files: ['convex/**'],
				rules: {
					'eslint/no-restricted-imports': [
						'error',
						{
							patterns: [
								{
									group: ['**/studio/src/**'],
									message: 'Use a shared workspace package for code used by Convex and Studio.',
								},
							],
						},
					],
				},
			},
		],
	},
});
