import * as Sentry from '@sentry/react';
import { embedded } from '../embed/mode';
import { sentryDsn, sentryTunnelPath } from './sentry-config';

/** The origin of the page that framed this embed, never its path */
function hostOrigin(): string {
	const origin = location.ancestorOrigins?.[0];
	if (origin !== undefined) {
		return origin;
	}
	try {
		return new URL(document.referrer).origin;
	} catch {
		return 'unknown';
	}
}

// A thrown object can contain log data, even when the exception message is empty.
export function filterMobileError(event: Sentry.ErrorEvent) {
	delete event.request;
	delete event.transaction;
	delete event.extra;
	delete event.message;
	delete event.breadcrumbs;
	for (const exception of event.exception?.values ?? []) {
		delete exception.value;
	}
	return event;
}

// A navigation breadcrumb can keep an invite or team key long after Studio leaves Cloud.
function includesCloudLink(value: unknown) {
	// The SDK normalizes console arguments and thrown objects into nested JSON before this hook.
	return /[?#&](?:invite|secret)=/u.test(JSON.stringify(value));
}

export function filterStudioError(event: Sentry.ErrorEvent) {
	delete event.request;
	delete event.transaction;
	if (includesCloudLink(event.extra)) {
		delete event.extra;
	}
	if (event.breadcrumbs) {
		event.breadcrumbs = event.breadcrumbs.filter((crumb) => !includesCloudLink(crumb));
	}
	if (includesCloudLink(event.message) || includesCloudLink(event.exception)) {
		return filterMobileError(event);
	}
	return event;
}

// See the platforms spec's error reports requirement for what may be sent.
export function startSentry() {
	// Web previews serve the production bundle on loopback; local desktop packages are marked at build time.
	const localPreview =
		import.meta.env.VITE_DOGLOG_LOCAL_PREVIEW === '1' ||
		(!STUDIO_NATIVE && /^(localhost|127\.[\d.]+|\[::1\])$|\.localhost$/u.test(location.hostname));
	const mobile = import.meta.env.VITE_DOGLOG_IOS_RENDERER === '1';
	const productionWeb = import.meta.env.PROD && !STUDIO_NATIVE && !mobile && !localPreview;

	Sentry.init({
		dsn: sentryDsn,
		enabled: import.meta.env.PROD && !STUDIO_SYSTEMCORE && !(mobile && navigator.userAgent.endsWith('StudioDev')),
		...(mobile && { maxBreadcrumbs: 0 }),
		beforeSend: mobile ? filterMobileError : filterStudioError,
		environment: import.meta.env.DEV || (!mobile && localPreview) ? 'development' : 'production',
		initialScope: {
			tags: {
				platform: mobile ? (location.protocol === 'studio:' ? 'ios' : 'android') : STUDIO_DESKTOP ? 'desktop' : 'web',
				// Only the host page's origin, its path can say what's being reviewed
				...(embedded && !mobile && { embed: true, embed_host: hostOrigin() }),
			},
		},
		...(productionWeb &&
			location.origin === 'https://doglog.studio' && {
				tunnel: sentryTunnelPath,
				transportOptions: { fetchOptions: { credentials: 'omit', referrerPolicy: 'no-referrer' } },
			}),
		...(productionWeb && {
			tracesSampleRate: 0.1,
			integrations: [Sentry.browserTracingCoreIntegration()],
			beforeSendSpan(span) {
				// Page URLs and referrers can contain log URLs or dashboard IDs.
				delete span.attributes['url.full'];
				delete span.attributes['url.path'];
				delete span.attributes['url.query'];
				delete span.attributes['url.fragment'];
				delete span.attributes['http.request.header.referer'];
				return span;
			},
		}),
	});
}
