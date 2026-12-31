import 'dotenv/config';
import { handleAudioAnalyzeRequest } from '../../server/audioAnalysisService.ts';

export default async function handler(req: any, res: any) {
  await handleAudioAnalyzeRequest(req, res);
}
