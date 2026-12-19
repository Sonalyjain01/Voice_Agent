import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*', '.agents/**/*'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
