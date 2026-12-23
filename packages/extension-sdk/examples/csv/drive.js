// This recorder writes two numeric columns, with time in seconds and speed in m/s.
const header = 'timestamp,speed';

/** @satisfies {import('@team581/doglog-studio-extension/parser').LogParser} */
const parser = {
	detectPrefix: {
		bytes: header.length + 2,
		test(prefix) {
			return new TextDecoder().decode(prefix).split(/\r?\n/u)[0] === header;
		},
	},
	/** @returns {Promise<void>} */
	parse(file, log) {
		return parser.parseStream(file.stream(), log);
	},
	async parseStream(stream, log) {
		const speed = log.createEntry('/Drive/Speed', 'double', { unit: 'm/s' });
		let lineNumber = 0;
		/** @param {string} line */
		function readLine(line) {
			lineNumber++;
			if (lineNumber === 1) {
				if (line.trimEnd() !== header) throw new Error('Expected a timestamp,speed header.');
				return;
			}
			if (!line.trim()) return;
			const fields = line.split(',');
			if (fields.length !== 2 || fields.some((field) => !field.trim() || !Number.isFinite(Number(field)))) {
				throw new Error(`Expected a timestamp and speed on line ${lineNumber}.`);
			}
			speed.append(Number(fields[0]), Number(fields[1]));
		}
		let pending = '';
		for await (const chunk of stream.pipeThrough(new TextDecoderStream())) {
			const lines = (pending + chunk).split('\n');
			pending = lines.pop() ?? '';
			for (const line of lines) readLine(line);
		}
		readLine(pending);
	},
};
export default parser;
