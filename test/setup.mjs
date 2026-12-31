// Registers module hooks so the app's data layer (src/database, src/services)
// can run under Node's built-in test runner. See test/hooks.mjs.
import { register } from 'node:module';

register('./hooks.mjs', import.meta.url);
