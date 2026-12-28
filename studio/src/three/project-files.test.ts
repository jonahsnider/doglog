import { expect, test } from 'vite-plus/test';
import { withFolderRobots } from '@/three/project-files';

const comp = { name: 'Comp', path: '/robot' };
const practice = { name: 'Practice', path: '/robot' };
const before = { name: 'Before', path: '/before' };
const after = { name: 'After', path: '/after' };

test("a folder's robots follow its config in place", () => {
	expect(withFolderRobots([before, comp, after], [comp], ['Practice', 'Comp'])).toEqual([
		before,
		practice,
		comp,
		after,
	]);
	expect(withFolderRobots([before, comp, practice], [comp, practice], ['Practice'])).toEqual([before, practice]);
});

test("another project's robot with the same name is kept", () => {
	expect(withFolderRobots([comp, after], [comp], ['Comp', 'After'])).toEqual([comp, after]);
});

test("a folder removed while it was read isn't added again", () => {
	expect(withFolderRobots([after], [comp], ['Comp', 'Practice'])).toEqual([after]);
});
