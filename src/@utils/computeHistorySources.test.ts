import { getComputeJobs } from './compute'
import { getNodeComputeHistory } from './nodeComputeHistory'
import { fetchDataForMultipleChains } from './subgraph'

jest.mock('./nodeComputeHistory', () => ({ getNodeComputeHistory: jest.fn() }))
jest.mock('./subgraph', () => ({ fetchDataForMultipleChains: jest.fn() }))
jest.mock('./aquarius', () => ({}))
jest.mock('./provider', () => ({}))
jest.mock('./assetConvertor', () => ({}))
jest.mock('./ddo', () => ({}))
beforeEach(() => {
  jest.clearAllMocks()
})

test('loads OP Sepolia jobs without querying subgraph orders', async () => {
  ;(getNodeComputeHistory as jest.Mock).mockResolvedValue([
    { jobId: 'engine-job', providerUrl: 'node', dateCreated: '100' }
  ])
  const result = await getComputeJobs([11155420], '0x123')
  expect(result.computeJobs).toHaveLength(1)
  expect(fetchDataForMultipleChains).not.toHaveBeenCalled()
})

test('keeps Node jobs when the legacy subgraph fails', async () => {
  ;(fetchDataForMultipleChains as jest.Mock).mockRejectedValue(
    new Error('legacy unavailable')
  )
  ;(getNodeComputeHistory as jest.Mock).mockResolvedValue([
    { jobId: 'engine-job', dateCreated: '100' }
  ])
  const result = await getComputeJobs([32456, 11155420], '0x123')
  expect(result.computeJobs).toHaveLength(1)
  expect(result.error).toContain('legacy unavailable')
})

test('keeps legacy history for Use Cases on their own chain', async () => {
  ;(fetchDataForMultipleChains as jest.Mock).mockResolvedValue([])
  await getComputeJobs([32456], '0x123')
  expect(getNodeComputeHistory).not.toHaveBeenCalled()
  expect(fetchDataForMultipleChains).toHaveBeenCalled()
})

test('reports Node history failures rather than pretending there are no jobs', async () => {
  ;(getNodeComputeHistory as jest.Mock).mockRejectedValue(
    new Error('Node unavailable')
  )
  const result = await getComputeJobs([11155420], '0x123')
  expect(result.error).toContain('Node unavailable')
  expect(result.isLoaded).toBe(true)
})
