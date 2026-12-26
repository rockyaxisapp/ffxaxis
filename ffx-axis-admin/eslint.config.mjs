// Admin panel lint config — keeps the mobile app's rules out of this
// separate Next.js project (the workspace root has its own eslint config).
const config = [
  {
    ignores: ['.next/**', 'node_modules/**'],
  },
];

export default config;
