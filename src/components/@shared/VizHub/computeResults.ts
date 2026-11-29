import { ProviderInstance } from '@oceanprotocol/lib'
import type { CancelToken } from 'axios'
import type { Signer } from 'ethers'
import { getAsset } from '@utils/aquarius'
import { getNodeUseCaseResults, UseCaseResultFile } from '@utils/useCaseCompute'
import type { TextAnalysisResult } from '../../TextAnalysis/_types'

function visualizationField(filename: string): keyof TextAnalysisResult {
  const name = filename.toLowerCase().split('/').pop()
  if (!/\.(json|csv)$/.test(name)) return
  if (name.includes('wordcloud') || name.includes('word_cloud'))
    return 'wordcloud'
  if (name.includes('sentiment')) return 'sentiment'
  if (name.includes('date_distribution')) return 'dataDistribution'
  if (name.includes('email_distribution')) return 'emailDistribution'
  if (name.includes('document_summary')) return 'documentSummary'
}

function parseVisualizationResults(
  files: UseCaseResultFile[]
): TextAnalysisResult[] {
  return files.flatMap(({ filename, content }) => {
    const field = visualizationField(filename)
    if (!field || !content.trim()) return []

    try {
      let value = filename.toLowerCase().endsWith('.json')
        ? JSON.parse(content)
        : content

      if (field === 'sentiment') {
        if (typeof value === 'string') value = JSON.parse(value)
        if (
          !Array.isArray(value) ||
          !value.every(
            (category) =>
              typeof category?.name === 'string' &&
              Array.isArray(category.values) &&
              category.values.every(
                (point) =>
                  Array.isArray(point) &&
                  typeof point[0] === 'string' &&
                  Number.isFinite(point[1]) &&
                  (point.length === 2 ||
                    (point.length === 3 &&
                      Array.isArray(point[2]) &&
                      point[2].every((label) => typeof label === 'string')))
              )
          )
        )
          return []
      }

      return value == null ? [] : [{ [field]: value }]
    } catch {
      return []
    }
  })
}

export async function getVisualizationResults(
  job: ComputeJobMetaData,
  signer: Signer,
  cancelToken?: CancelToken
): Promise<TextAnalysisResult[]> {
  if (!signer) throw new Error('Connect the wallet that owns this compute job.')
  const files: UseCaseResultFile[] = []

  if (job.isOceanNodeJob) {
    files.push(
      ...(await getNodeUseCaseResults(
        job,
        signer,
        (filename) => !!visualizationField(filename)
      ))
    )
  } else {
    const dataset = await getAsset(job.inputDID[0], cancelToken)
    const endpoint = dataset?.services[0]?.serviceEndpoint
    if (!endpoint)
      throw new Error('The dataset compute provider is unavailable.')

    for (const [index, { filename }] of job.results.slice(0, 5).entries()) {
      if (!visualizationField(filename)) continue
      // Legacy Provider uses timestamp-based nonces for these calls.
      if (files.length) await new Promise((resolve) => setTimeout(resolve, 200))
      const url = await ProviderInstance.getComputeResultUrl(
        endpoint,
        signer,
        job.jobId,
        index
      )
      const response = await fetch(url)
      if (!response.ok)
        throw new Error('Could not download the visualization result.')
      files.push({ filename, content: await response.text() })
    }
  }

  const results = parseVisualizationResults(files)
  if (!results.length)
    throw new Error('The compute job has no supported visualization results.')
  return results
}
