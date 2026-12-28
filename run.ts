// Runs the script on a machine: here directly, elsewhere over the server user's own SSH.
import { spawn } from "node:child_process";
import { hostname } from "node:os";
import type { Machine } from "./config.ts";
import { SCRIPT } from "./script.ts";

const quote = (text: string) => `'${text.replaceAll("'", "'\\''")}'`;

/** The host to reach a machine over, or undefined for the one Pi runs on. */
export const sshOf = (machine: Machine, here = hostname()): string | undefined =>
	machine.hostname === here ? undefined : machine.ssh;

export function runOn(machine: Machine, args: readonly string[], timeout = 300_000): Promise<string> {
	const ssh = sshOf(machine);
	const [command, argv] =
		ssh === undefined
			? ["bash", ["-s", "--", ...args]]
			: [
					"ssh",
					[
						...["-T", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", "-o", "ServerAliveInterval=15"],
						ssh,
						["bash", "-s", "--", ...args.map(quote)].join(" "),
					],
				];
	return new Promise((resolve, reject) => {
		const child = spawn(command as string, argv as string[], { timeout });
		let out = "";
		let err = "";
		child.stdout.setEncoding("utf8").on("data", (text: string) => {
			out += text;
		});
		child.stderr.setEncoding("utf8").on("data", (text: string) => {
			err = (err + text).slice(-2_000);
		});
		child.on("error", reject);
		child.on("close", (code) =>
			code === 0 ? resolve(out) : reject(new Error(err.trim() || `${machine.name}: ended with ${code}`)),
		);
		child.stdin.on("error", () => {});
		child.stdin.end(SCRIPT);
	});
}
