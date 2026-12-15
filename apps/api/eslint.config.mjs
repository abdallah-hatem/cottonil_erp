import boundaries from 'eslint-plugin-boundaries';
import tseslint from 'typescript-eslint';

const persistence = ['src/database/**', 'src/**/*.repository.ts'];
const databaseBan = {
  group: ['**/database.service', '**/*.repository'],
  message: 'Controllers must delegate to a service.',
};
export default [
  {
    files: ['src/**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules: {
      'no-restricted-properties': [
        'error',
        ...['$queryRawUnsafe', '$executeRawUnsafe'].map((property) => ({
          property,
          message: 'Use parameterized Prisma queries.',
        })),
      ],
    },
  },
  {
    files: ['src/**/*.ts'],
    ignores: [...persistence, '**/*.spec.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@prisma/client',
              allowTypeImports: true,
              message: 'Only repositories may use Prisma at runtime.',
            },
          ],
          patterns: [
            {
              group: ['**/database.service'],
              message: 'Only repositories inject DatabaseService.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/**/*.controller.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        { paths: ['@prisma/client'], patterns: [databaseBan] },
      ],
    },
  },
  {
    files: ['src/**/*.ts'],
    plugins: { boundaries },
    settings: {
      'import/resolver': {
        typescript: { alwaysTryTypes: true, project: './tsconfig.json' },
        node: true,
      },
      // Elements are folders: one per business module (src/modules/<name>, src/core/<name>).
      'boundaries/elements': [
        { type: 'module', pattern: 'src/modules/*', capture: ['module'] },
        { type: 'core', pattern: 'src/core/*', capture: ['module'] },
        { type: 'core-root', pattern: 'src/core' },
        { type: 'common', pattern: 'src/common/*' },
        { type: 'common', pattern: 'src/common' },
      ],
      // A module's front door is its index.ts.
      'boundaries/files': [
        { category: 'front-door', pattern: 'src/modules/*/index.ts' },
        { category: 'front-door', pattern: 'src/core/*/index.ts' },
      ],
    },
    rules: {
      // The last matching policy decides.
      'boundaries/dependencies': [
        'error',
        {
          default: 'allow',
          policies: [
            {
              // Another module's internals — services, repositories, domain — are off limits…
              from: { element: { types: ['module', 'core'] } },
              disallow: {
                to: {
                  element: {
                    types: ['module', 'core'],
                    captured: { module: '!{{ from.element.captured.module }}' },
                  },
                },
              },
              message:
                "'{{from.element.captured.module}}' may import '{{to.element.captured.module}}' only through its index.ts (exported services), never its internals or repositories.",
            },
            {
              // …except through its index.ts.
              from: { element: { types: ['module', 'core'] } },
              allow: {
                to: {
                  element: { types: ['module', 'core'] },
                  file: { categories: 'front-door' },
                },
              },
            },
            {
              // core never depends on modules (module order: core ← HR).
              from: { element: { types: ['core', 'core-root'] } },
              disallow: { to: { element: { type: 'module' } } },
              message: 'core/ must never import modules/. Emit an event and let the module react.',
            },
            {
              // common is technical: it knows neither core nor modules.
              from: { element: { type: 'common' } },
              disallow: { to: { element: { types: ['core', 'core-root', 'module'] } } },
              message: 'common/ is technical and must not import core/ or modules/.',
            },
          ],
        },
      ],
    },
  },
];
