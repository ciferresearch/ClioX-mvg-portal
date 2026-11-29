import type { Signer } from 'ethers'
import JSZip from 'jszip'
import { getNodeJob, getNodeResult, isNodeJobSuccessful } from './nodeCompute'

export function matchesUseCaseJob(
  job: ComputeJobMetaData,
  algorithms: Record<number, string | string[]>,
  datasets?: Record<number, string[]>
): boolean {
  const allowedAlgorithms = algorithms[job.networkId]
  const allowedDatasets = datasets?.[job.networkId]
  return (
    !!job.algoDID &&
    [allowedAlgorithms].flat().includes(job.algoDID) &&
    (job.isOceanNodeJob ? isNodeJobSuccessful(job) : job.status === 70) &&
    (!datasets || !!job.inputDID?.some((did) => allowedDatasets?.includes(did)))
  )
}

export interface UseCaseResultFile {
  filename: string
  content: string
}

interface NodeResultReference {
  type: string
  filename?: string
  index?: number
}

export async function getNodeUseCaseResults(
  job: ComputeJobMetaData,
  signer: Signer,
  matchesFilename: (filename: string) => boolean
): Promise<UseCaseResultFile[]> {
  if (!signer) throw new Error('Connect the wallet that owns this compute job.')

  const isUsableOutput = (
    result: NodeResultReference
  ): result is { type: 'output'; filename: string; index: number } =>
    result.type === 'output' &&
    Number.isInteger(result.index) &&
    !!result.filename &&
    (result.filename.toLowerCase().endsWith('.zip') ||
      matchesFilename(result.filename))

  const reported: NodeResultReference[] = job.results || []
  let outputs = reported.filter(isUsableOutput)
  if (!outputs.length) {
    const latest = await getNodeJob(job.jobId)
    outputs = (latest.results || []).filter(isUsableOutput)
  }

  const archive =
    outputs.find(({ filename }) => filename.toLowerCase() === 'outputs.zip') ||
    outputs.find(({ filename }) => filename.toLowerCase().endsWith('.zip'))
  if (archive) {
    const blob = await getNodeResult(job.jobId, archive.index, signer)
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    const files = await Promise.all(
      Object.values(zip.files)
        .filter(({ dir, name }) => !dir && matchesFilename(name))
        .map(async (entry) => ({
          filename: entry.name,
          content: await entry.async('string')
        }))
    )
    if (files.length) return files
    outputs = outputs.filter(({ filename }) => matchesFilename(filename))
  }

  if (!outputs.length)
    throw new Error('No result files are available from the compute node.')

  const files: UseCaseResultFile[] = []
  for (const { index, filename } of outputs) {
    const blob = await getNodeResult(job.jobId, index, signer)
    files.push({ filename, content: await blob.text() })
  }
  return files
}
