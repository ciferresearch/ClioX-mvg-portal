import type { Signer } from 'ethers'
import { getNodeUseCaseResults } from '@utils/useCaseCompute'

function isFinalOutput(filename: string): boolean {
  return /^final_output.*\.json$/i.test(filename.split('/').pop())
}

export async function getChatbotKnowledgeResult(
  job: ComputeJobMetaData,
  signer: Signer
) {
  const results = await getNodeUseCaseResults(
    job,
    signer,
    (filename) =>
      isFinalOutput(filename) ||
      filename.split('/').pop().toLowerCase() === 'text_chunks.json'
  )
  return results.find(({ filename }) => isFinalOutput(filename)) || results[0]
}
