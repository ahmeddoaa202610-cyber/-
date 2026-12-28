import 'dotenv/config';
import { handleAdminApiRequest } from '../server/adminHandler.ts';

export default async function handler(req: any, res: any) {
  await handleAdminApiRequest(req, res);
}
