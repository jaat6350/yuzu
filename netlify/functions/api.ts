import serverless from 'serverless-http';
import { createApiApp } from '../../src/server/createApiApp.ts';

const app = createApiApp({ mountAtRoot: true });

export const handler = serverless(app);
