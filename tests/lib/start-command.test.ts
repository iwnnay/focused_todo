import { describe, it, expect } from 'vitest';
import {
	buildStartCommand,
	describeStartCommand,
	deriveDockerStopCommand,
	isServerType,
	parsePort,
	DEFAULT_DOCKER_STOP_COMMAND
} from '$lib/start-command';

describe('buildStartCommand', () => {
	it('starts a python project with the Nacelle entry point', () => {
		expect(buildStartCommand('python')).toBe('uv run start_server');
	});

	it('starts a node project with the dev script', () => {
		expect(buildStartCommand('node')).toBe('npm run dev');
	});

	it('starts a yarn project with the yarn dev script', () => {
		expect(buildStartCommand('yarn')).toBe('yarn dev');
	});

	it('rejects an unknown server type', () => {
		expect(() => buildStartCommand('ruby' as 'node')).toThrow(/unknown server type/);
	});
});

describe('describeStartCommand', () => {
	it('shows the env prefix a python server will be launched with', () => {
		expect(describeStartCommand('python', 8000)).toBe('PORT=8000 uv run start_server');
	});

	it('shows the env prefix a node server will be launched with', () => {
		expect(describeStartCommand('node', 7010)).toBe('PORT=7010 npm run dev');
	});

	it('shows the env prefix a yarn server will be launched with', () => {
		expect(describeStartCommand('yarn', 5173)).toBe('PORT=5173 yarn dev');
	});
});

describe('deriveDockerStopCommand', () => {
	it('turns the default up command into down', () => {
		expect(deriveDockerStopCommand('docker compose up -d')).toBe('docker compose down');
	});

	it('keeps flags that precede the verb', () => {
		expect(deriveDockerStopCommand('docker compose -f other.yml up -d --build')).toBe(
			'docker compose -f other.yml down'
		);
	});

	it('handles the hyphenated legacy binary', () => {
		expect(deriveDockerStopCommand('docker-compose up')).toBe('docker-compose down');
	});

	it('falls back to a plain down for an empty command', () => {
		expect(deriveDockerStopCommand('')).toBe(DEFAULT_DOCKER_STOP_COMMAND);
	});

	it('falls back to a plain down for something that is not compose', () => {
		expect(deriveDockerStopCommand('make services')).toBe(DEFAULT_DOCKER_STOP_COMMAND);
	});
});

describe('parsePort', () => {
	it.each(['', null, undefined])('requires a port, rejecting %s', (value) => {
		expect(() => parsePort(value)).toThrow(/a port is required/);
	});

	it('accepts a numeric string', () => {
		expect(parsePort(' 7010 ')).toBe(7010);
	});

	it('accepts a number', () => {
		expect(parsePort(3000)).toBe(3000);
	});

	it.each([0, 65536, -1, 1.5, 'abc'])('rejects %s', (value) => {
		expect(() => parsePort(value)).toThrow(/between 1 and 65535/);
	});
});

describe('isServerType', () => {
	it('accepts the three supported types', () => {
		expect(isServerType('python')).toBe(true);
		expect(isServerType('node')).toBe(true);
		expect(isServerType('yarn')).toBe(true);
	});

	it('rejects anything else', () => {
		expect(isServerType('svelte')).toBe(false);
		expect(isServerType(null)).toBe(false);
	});
});
