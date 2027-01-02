// oxlint-disable typescript/no-unsafe-type-assertion -- Test accounts and links use stand-ins for opaque Cloud IDs.
// oxlint-disable landmines/no-test-doubles -- The dashboard store needs browser storage in this test.
import { splitDashboards, combineDashboards } from '@/dashboards/panes';
import { runAgentCommand } from '@/agent/registry';
import { afterAll, expect, test, vi } from 'vite-plus/test';
import { cloudReadyStore, cloudSessionStore, currentCloudScope } from '@/cloud/session';
import {
	createDashboard,
	deleteDashboards,
	getDashboard,
	getDoc,
	getSharing,
	getSidebarRows,
	openIdsIn,
	placeItems,
	reopenClosedDashboards,
	topPlacement,
	updateDashboard,
} from '@/dashboards/dashboards';
import { createFolder, folderContents } from '@/dashboards/folders';
import { connectedRobot, liveLink, localId, guestScope, verifiedLink } from '@/dashboards/scope';
import { migrateRobotDashboards, shareDashboards } from '@/dashboards/sharing';
import { readDashboardDoc, writeSharing } from '@doglog/dashboards/dashboards/doc';
import type { Id } from '../../../cloud/convex/_generated/dataModel';
import { syncBridge } from './bridge';

const storage = new Map<string, string>();
vi.stubGlobal('localStorage', {
	getItem: (key: string) => storage.get(key) ?? null,
	setItem: (key: string, value: string) => storage.set(key, value),
});
afterAll(() => vi.unstubAllGlobals());

test('the robot edits a separate copy until a member verifies this exact link', () => {
	const session = {
		userId: 'driver' as Id<'users'>,
		teamId: 'dogs' as Id<'teams'>,
		membershipId: 'current' as Id<'memberships'>,
	};
	const link = {
		robotId: crypto.randomUUID(),
		membershipId: session.membershipId,
		ours: true,
		id: 'first' as Id<'robotLinks'>,
	};
	cloudSessionStore.set(session);
	cloudReadyStore.set(true);
	const { id } = createDashboard();
	shareDashboards([id]);
	connectedRobot.set(link.robotId);
	liveLink.set(link.id);
	const guest = guestScope();
	const key = localId(guest, id);
	syncBridge();
	expect(getDashboard(key)).toBeUndefined();
	verifiedLink.set(link);
	syncBridge();
	expect(getSidebarRows().shared.map((row) => row.id)).toEqual([id]);
	verifiedLink.set(undefined);
	cloudReadyStore.set(false);
	updateDashboard(key, (d) => ({ ...d, name: 'From robot' }));
	const folder = createFolder(guest, openIdsIn(guest), topPlacement, 'Drive');
	placeItems(guest, [key], { ...topPlacement, parentId: folder });
	syncBridge();
	expect(readDashboardDoc(getDoc(id).doc).name).not.toBe('From robot');
	cloudReadyStore.set(true);
	verifiedLink.set(link);
	syncBridge();
	expect(getDashboard(id)?.name).toBe('From robot');
	expect(folderContents(currentCloudScope(), folder).dashboards).toEqual([id]);
	verifiedLink.set(undefined);
	deleteDashboards([key]);
	verifiedLink.set(link);
	syncBridge();
	expect(getSharing(id).deletedAt).toBeDefined();
	verifiedLink.set(undefined);
	reopenClosedDashboards();
	verifiedLink.set(link);
	syncBridge();
	expect(getDashboard(id)?.name).toBe('From robot');
	verifiedLink.set(undefined);
	updateDashboard(key, (d) => ({ ...d, name: 'Expired edit' }));
	liveLink.set('second');
	verifiedLink.set({ ...link, id: 'second' as Id<'robotLinks'> });
	syncBridge();
	expect(getDashboard(id)?.name).toBe('From robot');
});

test('upgrading an address-based folder keeps its dashboard local even on the same network', () => {
	const address = '10.5.81.2';
	const { id } = createDashboard();
	const { doc } = getDoc(id);
	writeSharing(doc, { scope: address });
	doc.commit();
	const folder = createFolder(address, [id], topPlacement, 'Pit crew');
	placeItems(address, [id], { ...topPlacement, parentId: folder });
	migrateRobotDashboards();
	migrateRobotDashboards();
	expect(getSharing(id).scope).toBeUndefined();
	const rows = getSidebarRows().local;
	const folders = rows.filter((row) => row.kind === 'folder').filter((row) => row.folder.name === 'Pit crew');
	expect(folders).toHaveLength(1);
	expect(rows.find((row) => row.id === id)?.parentId).toBe(folders[0]?.id);
});

test('offline team dashboards cannot be closed or partially merged into another dashboard', async ({
	onTestFinished,
}) => {
	const session = cloudSessionStore.get();
	const ready = cloudReadyStore.get();
	cloudSessionStore.set({
		userId: 'driver' as Id<'users'>,
		teamId: 'pit' as Id<'teams'>,
		membershipId: 'pit-driver' as Id<'memberships'>,
	});
	cloudReadyStore.set(true);
	const first = createDashboard();
	const second = createDashboard();
	onTestFinished(() => {
		cloudReadyStore.set(true);
		deleteDashboards([first.id, second.id]);
		cloudSessionStore.set(session);
		cloudReadyStore.set(ready);
	});
	expect(shareDashboards([second.id])).toBe(true);
	cloudReadyStore.set(false);
	expect(splitDashboards([first.id, second.id])).toBe(false);
	combineDashboards(first.id, second.id, 'left');
	await expect(
		runAgentCommand('dashboard_update', { dashboardId: second.id, shared: false, name: 'Renamed' }),
	).rejects.toThrow(/sharing/u);
	expect(getDashboard(second.id)?.name).toBe(second.name);
	await expect(runAgentCommand('dashboard_delete', { dashboardId: second.id })).rejects.toThrow(/Connect/u);
	await expect(runAgentCommand('dashboard_combine', { dashboardIds: [first.id, second.id] })).rejects.toThrow(
		/Connect/u,
	);
	await Promise.resolve();
	expect(getDashboard(first.id)?.layout).toEqual(first.layout);
	expect(getDashboard(second.id)?.shared).toBe(true);
	cloudReadyStore.set(true);
	expect(splitDashboards([first.id, second.id])).toBe(true);
	expect(getDashboard(second.id)).toBeUndefined();
});
