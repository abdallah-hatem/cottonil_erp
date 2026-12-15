require('./test/require-actions.cjs');

module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  testRegex: '.*\\.spec\\.ts$',
  testTimeout: 60000,
};
