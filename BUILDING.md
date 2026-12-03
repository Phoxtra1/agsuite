# AGsuite build and dependency maintenance

## Supported build environment
- Node.js 22
- npm 10 (the lockfile is generated and verified with npm)

## Dependency changes
When adding, removing, or changing dependencies in `package.json`, regenerate and commit the lockfile:

```sh
npm install --package-lock-only --ignore-scripts --no-audit --no-fund
npm ci
npm run build
npm test
```

Do not edit `package-lock.json` by hand. The `Repair npm lockfile` GitHub Actions workflow also regenerates it when `package.json` changes. The application verification workflow runs again after a successful repair and checks the lockfile with `npm ci` before building or testing.

A change is not considered verified until the complete application workflow passes.
