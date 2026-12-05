// Whether a dashboard accepts a ticket, and how the ticket moves the dashboard to the team's current epoch.
//
// Changing the team's encryption doesn't need Convex to call the dashboard. An admin stages a snapshot encoded for the
// next epoch, which pauses uploads, and gets a receipt. Convex changes the epoch only with a receipt from every
// dashboard, and only while they're recent. The first ticket for the next epoch then swaps in the staged snapshot. A
// ticket for the current epoch issued after receipts expire proves Convex didn't change it, so the snapshot is dropped.
import { clockSkew, closeCodes, receiptTtl } from './protocol';
import type { Ticket } from './tokens';

export type Admission =
	| { refused: (typeof closeCodes)[keyof typeof closeCodes] }
	/** `initialize` stores the ticket's epoch, `advance` moves to it, and `drop-staged` drops the staged snapshot */
	| { refused?: undefined; change?: 'initialize' | 'advance' | 'drop-staged' };

export interface DashboardState {
	/** `undefined` before anything is stored */
	epoch: number | undefined;
	/** When a snapshot was staged for the next epoch, if one is */
	stagedAt: number | undefined;
	revoked: boolean;
}

export function admit(ticket: Ticket, state: DashboardState, now: number): Admission {
	if (ticket.expires <= now) {
		return { refused: closeCodes.expired };
	}
	if (state.revoked) {
		return { refused: closeCodes.revoked };
	}
	if (state.epoch === undefined) {
		return { change: 'initialize' };
	}
	if (ticket.epoch < state.epoch) {
		return { refused: closeCodes.epoch };
	}
	if (ticket.epoch > state.epoch) {
		return { change: 'advance' };
	}
	// Convex can't accept the receipt anymore, and was still on this epoch after it expired
	if (state.stagedAt !== undefined && ticket.issued > state.stagedAt + receiptTtl + clockSkew) {
		return { change: 'drop-staged' };
	}
	return {};
}
