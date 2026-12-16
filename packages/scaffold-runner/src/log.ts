/** The runner's log: one line per event on stdout. Never given a token. */
export interface Log {
  info(line: string): void;
  error(line: string): void;
}

export const consoleLog: Log = {
  info: (line) => process.stdout.write(`${new Date().toISOString()} ${line}\n`),
  error: (line) => process.stderr.write(`${new Date().toISOString()} ERROR ${line}\n`),
};

export const silentLog: Log = { info: () => {}, error: () => {} };
