import { execFile } from 'node:child_process';
import type { GitOutcome } from './git';

const defaultTimeoutMilliseconds = 30_000;
const maximumBufferBytes = 64 * 1024 * 1024;

const describeFailure = (
	args: string[],
	cwd: string,
	operation: string,
	error: Error & { code?: unknown },
	output: string
): string => {
	const subcommand = args[0] ?? '(none)';
	return typeof error.code === 'number'
		? `${operation} in ${cwd}: git ${subcommand} exited with status ${error.code}: ${output || 'no output'}`
		: `${operation} in ${cwd}: could not run git ${subcommand}: ${error.message}`;
};

export const runGitAsync = (
	args: string[],
	cwd: string,
	operation: string,
	timeoutMilliseconds = defaultTimeoutMilliseconds
): Promise<GitOutcome> =>
	new Promise((resolveOutcome) => {
		execFile(
			'git',
			args,
			{
				cwd,
				encoding: 'utf8',
				timeout: timeoutMilliseconds,
				maxBuffer: maximumBufferBytes,
				windowsHide: true
			},
			(error, stdout, stderr) => {
				const output = [stdout.trim(), stderr.trim()].filter(Boolean).join('\n');
				resolveOutcome({
					stdout,
					output,
					failure: error ? describeFailure(args, cwd, operation, error, output) : null
				});
			}
		);
	});
