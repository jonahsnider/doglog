import * as z from 'zod';

// HALSim sends raw 16-bit motor values even though the protocol schema lists 0 to 1.
const strength = z.int().min(0).max(65535);
const joystick = z.object({
	type: z.literal('Joystick'),
	device: z.string().regex(/^[0-5]$/u),
	data: z.object({ '<rumble_left': strength.optional(), '<rumble_right': strength.optional() }),
});

export type JoystickMessage = z.infer<typeof joystick>;
const message = z.discriminatedUnion('type', [
	joystick,
	z.object({ type: z.literal('DriverStation'), data: z.record(z.string(), z.unknown()) }),
]);

export function parseMessage(text: string): z.infer<typeof message> | undefined {
	try {
		return message.safeParse(JSON.parse(text)).data;
	} catch {
		return undefined;
	}
}
