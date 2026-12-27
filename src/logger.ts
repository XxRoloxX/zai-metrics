type Fields = Record<string, unknown>;

function write(stream: NodeJS.WriteStream, level: string, message: string, fields: Fields) {
  stream.write(`${JSON.stringify({ time: new Date().toISOString(), level, message, ...fields })}\n`);
}

// Warnings and errors go to stderr: that is the application's error log.
export const log = {
  info: (message: string, fields: Fields = {}) => write(process.stdout, 'info', message, fields),
  warn: (message: string, fields: Fields = {}) => write(process.stderr, 'warn', message, fields),
  error: (message: string, fields: Fields = {}) => write(process.stderr, 'error', message, fields),
};
