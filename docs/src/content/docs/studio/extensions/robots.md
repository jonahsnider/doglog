---
title: Use your team's robots in an extension
description: Show the robots from DogLog Studio's robot projects in Studio's widgets or your own Three.js scene.
sidebar:
  label: Use your team's robots
---

Your extension can use every robot in Studio, from projects on the device and in the team's Cloud. Before you start, [add a robot to Studio](/studio/robot-model) and build an extension with a working React widget, such as the one from [Build your first widget](/studio/extensions).

## Show a robot in Studio's widgets

Pass the robot's name to `Robot` or `Swerve`, or to a robot or ghost on a `Field`. Studio loads its models and moves its parts with the entries in its configuration.

```jsx
import { Field, Robot } from '@team581/doglog-studio-extension/ui';

function RobotReview() {
	return (
		<div style={{ display: 'grid', gridTemplateRows: '1fr 1fr', height: '100vh' }}>
			<Robot robot="2026 Competition" />
			<Field view="3d" entries={[{ entry: '/Robot/Pose', robot: '2026 Competition' }]} />
		</div>
	);
}
```

Without a name, these widgets show the robot the user picked last in Studio.

## Let the user choose a robot

```jsx
import { useState } from 'react';
import { Robot } from '@team581/doglog-studio-extension/ui';
import { useRobots } from '@team581/doglog-studio-extension/widget';

function RobotPicker() {
	const robots = useRobots();
	const [name, setName] = useState();
	return (
		<div style={{ display: 'grid', gridTemplateRows: 'auto 1fr', height: '100vh' }}>
			<select
				aria-label="Robot"
				value={name ?? robots?.find((robot) => robot.isDefault)?.name ?? ''}
				onChange={(event) => setName(event.target.value)}
			>
				<option value="" disabled>
					Choose a robot
				</option>
				{robots?.map((robot) => (
					<option key={robot.name}>{robot.name}</option>
				))}
			</select>
			<Robot robot={name} />
		</div>
	);
}
```

## Draw a robot in your own scene

1. Install Three.js.

   ```sh
   npm install three
   ```

2. Create `load-robot.js`. It loads the robot's model, separates its moving parts and returns a joint for each one.

   ```js
   import { loadRobotModel } from '@team581/doglog-studio-extension/widget';
   import { Group, Matrix4 } from 'three';
   import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
   import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

   const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

   export async function loadRobot(robot) {
   	const object = new Group();
   	async function load(part) {
   		const { data, nodes } = await loadRobotModel(robot.name, part);
   		const { scene, parser } = await loader.parseAsync(data, '');
   		scene.applyMatrix4(new Matrix4().fromArray(robot.mount));
   		object.add(scene);
   		return { scene, parser, nodes };
   	}

   	const body = await load();
   	const joints = new Map();
   	for (const part of robot.parts) {
   		const pivot = new Group();
   		pivot.applyMatrix4(new Matrix4().fromArray(part.origin));
   		object.add(pivot);
   		const joint = new Group();
   		pivot.add(joint);
   		joints.set(part.name, joint);
   		// This part has its own model
   		if (!part.nodes) joint.attach((await load(part.name)).scene);
   	}
   	// The other parts are nodes of the robot's model
   	for (const { index, part } of body.nodes) {
   		const node = await body.parser.getDependency('node', index);
   		(joints.get(part) ?? body.scene).attach(node);
   	}
   	for (const { name, parent } of robot.parts) {
   		if (parent) joints.get(parent).attach(joints.get(name).parent);
   	}
   	return { object, joints };
   }
   ```

3. Load a robot that has a model, and add it to your scene. Robots use meters, with X forward, Y left and Z up, so point the camera's up direction along Z.

   ```js
   camera.up.set(0, 0, 1);

   if (robot.hasModel) {
   	const { object, joints } = await loadRobot(robot);
   	scene.add(object);
   }
   ```

4. Move a joint when its entry changes. This example moves an elevator whose entry is in meters.

   ```js
   const { rest, ratio } = part.motion;
   joints.get(part.name).position.z = (value - rest) * ratio;
   ```

   For a part that turns, set `rotation.x`, `rotation.y` or `rotation.z` in radians for `roll`, `pitch` or `yaw`. See [`PartMotion`](/studio/extensions/reference#robots) for units, limits and parts moved by a `Pose3d`.

5. Load the robot again when its `revision` changes. In React, use it as the component's key.

   ```jsx
   <RobotScene key={robot.revision} robot={robot} />
   ```

## Test it

1. Open a log, then show your widget or page in Studio.
2. Play the log and check that the robot's parts move.
3. Change the robot in **Settings → Robot projects → Edit robots** and check that your extension updates.
4. [Package the extension](/studio/extensions/publishing) and test it again.
