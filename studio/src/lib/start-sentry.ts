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
		...(mobile && {
			maxBreadcrumbs: 0,
			beforeSend: filterMobileError,
		}),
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
				delete span.attributes['http.request.header.referer'];
				return span;
			},
			beforeSend(event) {
				// Browser tracing also adds the raw pathname as the transaction name on error events.
				delete event.transaction;
				return event;
			},
		}),
	});
}
