export const hootNotice = {
	title: '.hoot support removed',
	description:
		"CTRE asked me in writing to remove .hoot file support from DogLog Studio. CTRE has said that Studio's implementation is not in line with their EULA. To view your logs in Studio, use CTRE's owlet CLI to convert .hoot files to .wpilog first.",
	url: 'https://www.chiefdelphi.com/t/doglog-studio/527008/38?u=jonahsnider',
};

export const isHootFile = (name: string) => /\.hoot$/iu.test(name);
