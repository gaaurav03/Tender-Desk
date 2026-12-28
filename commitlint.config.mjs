// Commit messages follow Conventional Commits: `type(scope): summary`, e.g. `fix(api): check roles on uploads`.
export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'scope-enum': [
      1,
      'always',
      [
        'api',
        'web',
        'worker',
        'portal',
        'core',
        'domain',
        'db',
        'documents',
        'messaging',
        'connectors',
        'config',
        'ci',
        'deps',
        'docs',
        'plan',
        'deploy',
        'security',
        'tests',
      ],
    ],
    'body-max-line-length': [0],
    'footer-max-line-length': [0],
  },
};
