const API = '^apps/api/src/';
const forbid = (name, from, to) => ({ name, severity: 'error', from, to });
const shared = ['^@cottonil/shared(/|$)', '(^|/)(packages/shared|node_modules/@cottonil/shared)/'];
module.exports = {
  forbidden: [
    forbid(
      'web-core-independent',
      { path: '^apps/web/src/(core|lib|shared)/' },
      { path: '^apps/web/src/(modules|app)/' },
    ),
    forbid(
      'web-modules-independent',
      { path: '^apps/web/src/modules/([^/]+)/' },
      { path: '^apps/web/src/(modules/|app/)', pathNot: '^apps/web/src/modules/$1/' },
    ),
    forbid(
      'web-public-index',
      { path: '^apps/web/src/app/' },
      { path: '^apps/web/src/modules/[^/]+/(?!index\\.ts$)' },
    ),
    forbid('apps-use-shared-contracts', { path: '^apps/web/src/' }, { path: '^apps/api/' }),
    forbid('no-circular', {}, { circular: true }),
    forbid('no-unresolved-local-imports', {}, { couldNotResolve: true, path: '^(\\.|@/)' }),
    forbid(
      'core-never-imports-business-modules',
      { path: API + 'core/' },
      { path: API + 'modules/' },
    ),
    forbid(
      'infrastructure-is-technical',
      { path: API + '(common|database)/' },
      { path: API + '(core|modules)/' },
    ),
    ...['modules', 'core'].flatMap((layer) => {
      const root = API + layer + '/';
      const internal = { path: root + '[^/]+/', pathNot: root + '[^/]+/index\\.ts$' };
      return [
        forbid(
          layer + '-use-public-index',
          { path: root + '([^/]+)/' },
          { ...internal, pathNot: [root + '$1/', internal.pathNot] },
        ),
        forbid(
          layer + '-external-imports-use-public-index',
          { path: API, pathNot: root + '[^/]+/' },
          internal,
        ),
      ];
    }),
    forbid(
      'repositories-own-database-access',
      { path: API, pathNot: [API + 'database/', '\\.(repository|spec)\\.ts$'] },
      { path: API + 'database/database\\.service\\.ts$' },
    ),
    forbid(
      'domain-is-pure',
      { path: API + '(modules/[^/]+/(|[^/]+/)domain/)', pathNot: '\\.spec\\.ts$' },
      { pathNot: [API + '$1', ...shared] },
    ),
    forbid(
      'shared-is-independent',
      { path: '^packages/shared/' },
      { path: '(^apps/|(^|/)(@nestjs|@prisma|react|next)/)' },
    ),
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^|/)(dist|coverage)/' },
    tsPreCompilationDeps: true,
    combinedDependencies: true,
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
      extensions: ['.ts', '.tsx', '.js', '.mjs', '.cjs', '.json'],
    },
  },
};
