import { codeLanguage } from "@earendil-works/pi-roam/v1/web";

/** Extensions the page's colors know by no name, and `.h`: C++ colors C too, and most headers here are C++. */
const MORE: ReadonlyMap<string, string> = new Map([
	["h", "cpp"],
	["ino", "cpp"],
	["cu", "cpp"],
	["cuh", "cpp"],
	["ipp", "cpp"],
	["tpp", "cpp"],
	["inl", "cpp"],
	["cl", "c"],
	["service", "ini"],
	["conf", "ini"],
	["cfg", "ini"],
	["code-workspace", "jsonc"],
]);

/** The language file `name` is colored in; `undefined`: plain. */
export function languageOf(name: string): string | undefined {
	const extension = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
	return MORE.get(extension) ?? codeLanguage(name);
}
