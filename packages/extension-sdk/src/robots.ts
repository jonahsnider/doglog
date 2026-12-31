/** A 4x4 transform in meters, in column-major order like Three.js's `Matrix4.elements` */
export type RobotTransform = readonly number[];
/** Meters along each axis, and degrees about it. X points forward, Y left and Z up. */
export type PartLimits = {
	readonly x?: number | undefined;
	readonly y?: number | undefined;
	readonly z?: number | undefined;
	readonly roll?: number | undefined;
	readonly pitch?: number | undefined;
	readonly yaw?: number | undefined;
};
/** How a part's entry moves it. With an `axis`, the entry is a number. Without one, it's a `Pose3d` of the pivot. */
export type PartMotion =
	| {
			readonly axis: keyof PartLimits;
			/** The entry's value where the CAD placed the part */
			readonly rest: number;
			/** How far the part moves for each unit its entry does */
			readonly ratio: number;
			/** Unit of the entry's values, `rest` and the limits. Studio picks one from the entry when it's `undefined`. */
			readonly unit: 'degrees' | 'radians' | 'rotations' | 'meters' | 'inches' | undefined;
			readonly min: number | undefined;
			readonly max: number | undefined;
	  }
	| { readonly axis?: undefined; readonly min: PartLimits | undefined; readonly max: PartLimits | undefined };
/** The way down to a node from a model's root. `id` has the CAD instance IDs it adds to the nodes above it. */
export type NodePath = readonly { readonly name: string; readonly id?: readonly string[] | undefined }[];
export type RobotPart = {
	readonly name: string;
	/** Name of the entry that moves the part */
	readonly entry: string | undefined;
	/** Name of the part it rides on */
	readonly parent: string | undefined;
	/** The part's pivot in robot coordinates, where the CAD placed it */
	readonly origin: RobotTransform;
	readonly motion: PartMotion;
	/** The nodes of the robot's model that are this part. `undefined` for a part with its own model. */
	readonly nodes: readonly NodePath[] | undefined;
	/** Nodes inside `nodes` that aren't part of it */
	readonly exclude: readonly NodePath[] | undefined;
};
/** A robot from a project on this device or in the user's team */
export type RobotInfo = {
	/** Unique in Studio, and the same on every device with the project */
	readonly name: string;
	/** Changes in this window when the robot's configuration or models do */
	readonly revision: number;
	/** Whether Studio's widgets use it when they aren't told which robot to show */
	readonly isDefault: boolean;
	/** Footprint in meters, with bumpers */
	readonly dimensions: { readonly length: number; readonly width: number };
	/** Whether it has a model to load. Studio draws its drivebase without one. */
	readonly hasModel: boolean;
	/** Moves models from CAD coordinates to robot coordinates */
	readonly mount: RobotTransform;
	readonly parts: readonly RobotPart[];
	/** Names of CAN devices, by bus, then by ID or model and ID, ex. `TalonFX-11` */
	readonly devices: Readonly<Record<string, Readonly<Record<string, string>>>>;
	/** Why the robot's configuration can't be read, if it can't */
	readonly error?: string | undefined;
};
export type RobotModel = {
	/** A binary glTF (.glb) file */
	readonly data: ArrayBuffer;
	/**
	 * Nodes to move out of the model, in order, by their index in the file. `part` is the part each belongs to, or
	 * `undefined` for one that goes back to the robot's body.
	 */
	readonly nodes: readonly { readonly index: number; readonly part: string | undefined }[];
};
export type RobotModelRequest = { readonly robot: string; readonly part?: string | undefined };
