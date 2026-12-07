import type { Signer } from 'ethers'
import JSZip from 'jszip'
import { getNodeJob, getNodeResult, OP_SEPOLIA } from '@utils/nodeCompute'
import { matchesUseCaseJob } from '@utils/useCaseCompute'
import { getChatbotKnowledgeResult } from '../Chatbot/knowledgeResult'
import { CAMEROON_GAZETTE_ALGO_DIDS } from '../../CameroonGazette/_constants'
import {
  CAMEROON_CHATBOT_ALGO_DIDS,
  CAMEROON_CHATBOT_DATASET_DIDS
} from '../../ChatbotCameroon/_constants'
import {
  TEXT_ANALYSIS_ALGO_DIDS,
  TEXT_ANALYSIS_DATASET_DIDS
} from '../../TextAnalysis/_constants'
import { getVisualizationResults } from './computeResults'

jest.mock('@utils/nodeCompute', () => ({
  ...jest.requireActual('@utils/nodeCompute'),
  getNodeJob: jest.fn(),
  getNodeResult: jest.fn()
}))
jest.mock('@utils/aquarius', () => ({ getAsset: jest.fn() }))

const signer = {} as Signer
const job: ComputeJobMetaData = {
  isOceanNodeJob: true,
  networkId: OP_SEPOLIA,
  algoDID: TEXT_ANALYSIS_ALGO_DIDS[OP_SEPOLIA][0],
  inputDID: TEXT_ANALYSIS_DATASET_DIDS[OP_SEPOLIA],
  jobId: 'engine-enron-job',
  owner: '0x123',
  dateCreated: '100',
  dateFinished: '110',
  status: 71,
  statusText: 'Job settling',
  terminationDetails: { exitCode: 0 },
  assetName: 'Clio-X | Enron Email dataset',
  assetDtSymbol: 'ENRON',
  expireTimestamp: 0,
  results: []
}

beforeEach(() => {
  jest.resetAllMocks()
})

test('only accepts a successful OP Sepolia job with both configured Enron DIDs', () => {
  const matches = (entry: ComputeJobMetaData) =>
    matchesUseCaseJob(
      entry,
      TEXT_ANALYSIS_ALGO_DIDS,
      TEXT_ANALYSIS_DATASET_DIDS
    )

  expect(matches(job)).toBe(true)
  expect(
    matches({
      ...job,
      algoDID:
        'did:op:1790f86fa4fef56cd81238839b832b3e5827ae2e96fee9cc3bd18d1af802d18f'
    })
  ).toBe(true)
  expect(matches({ ...job, status: 70 })).toBe(true)
  expect(matches({ ...job, inputDID: [] })).toBe(false)
  expect(matches({ ...job, algoDID: 'different-algorithm' })).toBe(false)
  expect(matches({ ...job, networkId: 32456 })).toBe(false)
  expect(matches({ ...job, terminationDetails: { exitCode: 1 } })).toBe(false)
})

test('imports the Enron ZIP using the result index returned by AgrospAI', async () => {
  jest.mocked(getNodeJob).mockResolvedValue({
    ...job,
    results: [{ type: 'output', filename: 'outputs.zip', index: 3 }]
  })
  const zip = new JSZip()
  zip.file(
    'outputs/wordcloud.json',
    '{"wordCloudData":[{"value":"email","count":2}]}'
  )
  zip.file('outputs/document_summary.json', '{"totalDocuments":2}')
  zip.file('outputs/date_distribution.csv', 'time,count\n2026-11-25,2\n')
  zip.file('outputs/email_distribution.csv', 'emails_per_day\n2\n')
  zip.file('outputs/cliox-input-contract.json', '{"diagnostic":true}')
  const contents = await zip.generateAsync({ type: 'arraybuffer' })
  jest.mocked(getNodeResult).mockResolvedValue({
    arrayBuffer: async () => contents
  } as Blob)

  await expect(getVisualizationResults(job, signer)).resolves.toEqual([
    { wordcloud: { wordCloudData: [{ value: 'email', count: 2 }] } },
    { documentSummary: { totalDocuments: 2 } },
    { dataDistribution: 'time,count\n2026-11-25,2\n' },
    { emailDistribution: 'emails_per_day\n2\n' }
  ])
  expect(getNodeJob).toHaveBeenCalledWith(job.jobId)
  expect(getNodeResult).toHaveBeenCalledTimes(1)
  expect(getNodeResult).toHaveBeenCalledWith(job.jobId, 3, signer)
})

test('reads a chatbot JSON file from the output archive and skips logs', async () => {
  const zip = new JSZip()
  zip.file(
    'outputs/final_output.json',
    '[{"id":"1","content":"A knowledge chunk"}]'
  )
  zip.file('outputs/algorithm.log', 'Task finished')
  const contents = await zip.generateAsync({ type: 'arraybuffer' })
  jest.mocked(getNodeResult).mockResolvedValue({
    arrayBuffer: async () => contents
  } as Blob)

  await expect(
    getChatbotKnowledgeResult(
      {
        ...job,
        results: [
          {
            type: 'algorithmLog',
            index: 2,
            filename: 'algorithm.log',
            filesize: 10
          },
          { type: 'output', index: 3, filename: 'outputs.zip', filesize: 30 }
        ]
      },
      signer
    )
  ).resolves.toEqual({
    filename: 'outputs/final_output.json',
    content: '[{"id":"1","content":"A knowledge chunk"}]'
  })
  expect(getNodeResult).toHaveBeenCalledTimes(1)
  expect(getNodeResult).toHaveBeenCalledWith(job.jobId, 3, signer)
})

test('matches the published Cameroon job and imports its Gazette text chunks', async () => {
  const cameroonJob: ComputeJobMetaData = {
    ...job,
    algoDID:
      'did:op:6d0341de8ad630b0bc50e380afcfec629e24f7d22ac017d5af2499f5c730531d',
    inputDID: [
      'did:op:78d187946861fdc17c85d9cf62163898b6dcc00977f3880c2e7c8da4250e453b'
    ],
    results: [
      { type: 'output', index: 3, filename: 'outputs.zip', filesize: 50 }
    ]
  }
  const zip = new JSZip()
  const chunks =
    '[{"id":"decree_general","content":"Gazette text","metadata":{"page":41}}]'
  zip.file('outputs/text_chunks.json', chunks)
  zip.file('outputs/unrelated.json', '{}')
  const contents = await zip.generateAsync({ type: 'arraybuffer' })
  jest.mocked(getNodeResult).mockResolvedValue({
    arrayBuffer: async () => contents
  } as Blob)

  expect(
    matchesUseCaseJob(
      cameroonJob,
      CAMEROON_CHATBOT_ALGO_DIDS,
      CAMEROON_CHATBOT_DATASET_DIDS
    )
  ).toBe(true)
  await expect(getChatbotKnowledgeResult(cameroonJob, signer)).resolves.toEqual(
    { filename: 'outputs/text_chunks.json', content: chunks }
  )
})

test('reports unavailable results without signing a request for a log', async () => {
  jest.mocked(getNodeJob).mockResolvedValue({
    ...job,
    results: [{ type: 'algorithmLog', filename: 'algorithm.log', index: 2 }]
  })

  await expect(getVisualizationResults(job, signer)).rejects.toThrow(
    'No result files are available from the compute node.'
  )
  expect(getNodeResult).not.toHaveBeenCalled()
})

test('matches the published Cameroon Analysis job and reads its five visualization files', async () => {
  const analysisJob: ComputeJobMetaData = {
    ...job,
    algoDID:
      'did:op:02c11317d284ba0d3e72c05eebb27d5ced9719ad5b95dca51c5ca8ef8914990e',
    results: [
      { type: 'output', index: 3, filename: 'outputs.zip', filesize: 50 }
    ]
  }
  const sentiment = [{ name: '0', values: [['1994-03-16T00:00:00Z', 1, []]] }]
  const zip = new JSZip()
  zip.file('outputs/document_summary.json', '{"totalDocuments":4}')
  zip.file(
    'outputs/wordcloud.json',
    '{"wordCloudData":[{"value":"decree","count":4}]}'
  )
  zip.file('outputs/sentiment.json', JSON.stringify(sentiment))
  zip.file('outputs/date_distribution.csv', 'time,count\n1994-03-16,4\n')
  zip.file('outputs/email_distribution.csv', 'emails_per_day\n1\n')
  const contents = await zip.generateAsync({ type: 'arraybuffer' })
  jest.mocked(getNodeResult).mockResolvedValue({
    arrayBuffer: async () => contents
  } as Blob)

  expect(matchesUseCaseJob(analysisJob, CAMEROON_GAZETTE_ALGO_DIDS)).toBe(true)
  expect(
    matchesUseCaseJob(
      { ...analysisJob, algoDID: CAMEROON_CHATBOT_ALGO_DIDS[OP_SEPOLIA] },
      CAMEROON_GAZETTE_ALGO_DIDS
    )
  ).toBe(false)
  await expect(getVisualizationResults(analysisJob, signer)).resolves.toEqual([
    { documentSummary: { totalDocuments: 4 } },
    { wordcloud: { wordCloudData: [{ value: 'decree', count: 4 }] } },
    { sentiment },
    { dataDistribution: 'time,count\n1994-03-16,4\n' },
    { emailDistribution: 'emails_per_day\n1\n' }
  ])
})
