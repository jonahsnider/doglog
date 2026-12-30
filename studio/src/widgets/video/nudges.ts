import { frameLength } from '@/widgets/video/state';

/** Buttons that fine-tune which moment of a video is shown, by seconds */
export const nudges = [
	{ label: '−0.1 s', description: 'Show the video 0.1 seconds earlier', by: -0.1 },
	{ label: '−1 frame', description: 'Show the video one frame earlier', by: -frameLength },
	{ label: '+1 frame', description: 'Show the video one frame later', by: frameLength },
	{ label: '+0.1 s', description: 'Show the video 0.1 seconds later', by: 0.1 },
];
