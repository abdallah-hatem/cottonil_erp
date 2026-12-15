// Shared by the package scripts, Jest config and the isolated database runner.
if (process.env.GITHUB_ACTIONS !== 'true') {
  throw new Error(
    'Cottonil tests run only in GitHub Actions. Use pnpm ci:local for static checks.',
  );
}
