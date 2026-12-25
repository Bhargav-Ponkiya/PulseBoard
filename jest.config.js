const base = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: __dirname,
  testEnvironment: 'node',
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.spec.json' }] },
  moduleNameMapper: { '^@app/([^/]+)$': '<rootDir>/libs/$1/src' },
};

/** `npm test` runs "unit" (no infrastructure); `npm run test:integration` needs Docker. */
module.exports = {
  projects: [
    { ...base, displayName: 'unit', testMatch: ['**/apps/**/*.spec.ts', '**/libs/**/*.spec.ts', '**/benchmark/**/*.spec.ts'] },
    {
      ...base,
      displayName: 'integration',
      testMatch: ['**/test/integration/**/*.int-spec.ts'],
    },
  ],
  collectCoverageFrom: ['apps/**/*.ts', 'libs/**/*.ts', '!**/*.spec.ts', '!**/main.ts'],
};
