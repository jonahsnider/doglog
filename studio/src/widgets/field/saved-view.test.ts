import { Vector3 } from 'three';
import { expect, test, vi } from 'vite-plus/test';
import { saveFieldView } from './saved-view';

test('reloading restores the camera and follow target in one pane and zoom in another', async () => {
	// oxlint-disable-next-line landmines/no-test-doubles -- Node provides sessionStorage without a localStorage file.
	vi.stubGlobal('localStorage', sessionStorage);
	vi.useFakeTimers();
	try {
		const orbit = { target: new Vector3(5, 3, 0), distance: 6, azimuth: -1, elevation: 0.5 };
		const camera = { orbit, azimuth: 0, size: { width: 800, height: 400 }, robot: new Vector3(4, 3, 0) };
		const view = { center: { x: 7, y: 4 }, metersPerPixel: 0.01 };
		saveFieldView('a', { follow: { id: 'robot' } });
		saveFieldView('a', { camera });
		saveFieldView('b', { shared: { from: '2d', view } });
		saveFieldView('a', { camera: { ...camera, orbit: { ...orbit, distance: 3 } } });
		vi.runAllTimers();
		vi.resetModules();
		const { fieldView } = await import('./saved-view');
		expect(fieldView('a')).toMatchObject({
			follow: { id: 'robot' },
			camera: { orbit: { distance: 3, target: { x: 5, y: 3, z: 0 } }, robot: { x: 4, y: 3, z: 0 } },
		});
		expect(fieldView('b')).toEqual({ shared: { from: '2d', view } });
	} finally {
		vi.useRealTimers();
		sessionStorage.removeItem('doglog-studio:field-view:a');
		sessionStorage.removeItem('doglog-studio:field-view:b');
		vi.unstubAllGlobals();
	}
});
