import { cronJobs } from 'convex/server';
import { internal } from './_generated/api';

const crons = cronJobs();

crons.daily('forget old run deletions', { hourUTC: 10, minuteUTC: 0 }, internal.runs.forgetDeletions, {});

export default crons;
