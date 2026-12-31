import type { RegisteredRouter } from '@tanstack/react-router';
let router: RegisteredRouter | undefined;

/** Lets commands show dashboards in this window, call once the router is created */
export function setAppRouter(appRouter: RegisteredRouter): void {
	router = appRouter;
}

/** The router of this window, see `setAppRouter()` */
export function getRouter(): RegisteredRouter {
	if (!router) {
		throw new Error('Navigation requested before the router was set');
	}
	return router;
}

export async function showDashboard(id: string): Promise<void> {
	await getRouter().navigate({ to: '/dashboards/$dashboardId', params: { dashboardId: id } });
}
