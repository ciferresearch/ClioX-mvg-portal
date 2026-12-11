import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Signer } from 'ethers'
import NodeCompute from '.'
import { getOceanNodeAssets, getOceanNodeAlgorithms } from '@utils/aquarius'
import { getNodeComputeHistory } from '@utils/nodeComputeHistory'
import { toast } from 'react-toastify'

import {
  getNodeEnvironments,
  prepareNodeCompute,
  startNodeCompute
} from '@utils/nodeCompute'
import {
  orderNodePaidAsset,
  prepareNodePaidCompute,
  startNodePaidCompute
} from '@utils/nodePaidCompute'
jest.mock('@utils/aquarius', () => ({
  getOceanNodeAlgorithms: jest.fn(),
  getOceanNodeAssets: jest.fn()
}))
jest.mock('@utils/nodeComputeHistory', () => ({
  getNodeComputeHistory: jest.fn()
}))
jest.mock('react-toastify', () => ({ toast: { error: jest.fn() } }))
jest.mock('../../../Profile/History/ComputeJobs', () => () => null)
jest.mock(
  '@shared/SuccessConfetti',
  () =>
    function Success({ success }) {
      return <div>{success}</div>
    }
)
jest.mock('@shared/FileIcon', () => () => null)
jest.mock('../Download/ContractingProvider', () => ({ PAYMENT_MODES: {} }))

jest.mock('wagmi', () => ({
  ...jest.requireActual('wagmi'),
  useAccount: () => ({ address: '0x123' }),
  useNetwork: () => ({ chain: { id: 11155420 } })
}))
jest.mock('@utils/nodeCompute', () => ({
  ...jest.requireActual('@utils/nodeCompute'),
  getNodeEnvironments: jest.fn(),
  prepareNodeCompute: jest.fn(),
  startNodeCompute: jest.fn()
}))
jest.mock('@utils/nodePaidCompute', () => ({
  ensurePrice: jest.fn(),
  orderNodePaidAsset: jest.fn(),
  prepareNodePaidCompute: jest.fn(),
  startNodePaidCompute: jest.fn()
}))
const service = {
  type: 'compute',
  id: 'service',
  serviceEndpoint: 'https://example.org',
  timeout: 0
}
const algorithm = {
  chainId: 11155420,
  id: 'did:op:algo',
  metadata: { name: 'Classifier', type: 'algorithm', algorithm: {} },
  services: [service],
  datatokens: [{ symbol: 'ALG' }],
  stats: { price: { value: 0 } }
} as AssetExtended
const asset = {
  chainId: 11155420,
  id: 'did:op:dataset',
  metadata: { name: 'Dataset', type: 'dataset', license: 'MIT' },
  services: [
    {
      ...service,
      compute: { publisherTrustedAlgorithms: [{ did: algorithm.id }] }
    }
  ],
  datatokens: [{ symbol: 'DT' }],
  stats: { price: { value: 0 } }
} as AssetExtended
const signer = {} as Signer
const walletSigner = {} as Signer
const plan = {
  datasets: [{ documentId: asset.id }],
  algorithm: { documentId: algorithm.id }
}
beforeEach(() => {
  jest.clearAllMocks()
  localStorage.clear()
  ;(getOceanNodeAlgorithms as jest.Mock).mockResolvedValue([
    algorithm,
    {
      ...algorithm,
      id: 'untrusted',
      metadata: { ...algorithm.metadata, name: 'Untrusted' }
    }
  ])
  ;(getNodeComputeHistory as jest.Mock).mockResolvedValue([])
  ;(prepareNodeCompute as jest.Mock).mockResolvedValue(plan)
  ;(startNodeCompute as jest.Mock).mockResolvedValue({ jobId: 'free-job' })
  ;(getNodeEnvironments as jest.Mock).mockResolvedValue([
    {
      id: 'room',
      description: 'AgrospAI CPU',
      free: {
        maxJobs: 2,
        minJobDuration: 10,
        maxJobDuration: 600,
        resources: [{ id: 'cpu', min: 1, max: 1 }]
      },
      maxJobs: 2,
      minJobDuration: 60,
      maxJobDuration: 3600,
      resources: [
        { id: 'cpu', min: 1, max: 2 },
        { id: 'ram', min: 1, max: 4 },
        { id: 'disk', min: 1, max: 10 }
      ],
      fees: { 11155420: [{ feeToken: 'test-token' }] }
    }
  ])
})

function renderPanel(displayAsset = asset) {
  return render(
    <NodeCompute
      asset={displayAsset}
      accountId="0x123"
      signer={signer}
      walletAccountId="0x456"
      walletSigner={walletSigner}
      isAccountIdWhitelisted
      dtBalance="0"
      file={undefined}
      fileIsLoading={false}
    />
  )
}

async function setup() {
  renderPanel()
  await screen.findByText('Classifier')
  await waitFor(() =>
    expect(screen.getByDisplayValue(algorithm.id)).toBeChecked()
  )
}

async function acceptTerms() {
  const button = screen.getByRole('button', { name: /compute job/i })
  expect(button).toBeDisabled()
  for (const box of screen.getAllByRole('checkbox')) fireEvent.click(box)
  await waitFor(() => expect(button).toBeEnabled())
  return button
}

test('shows the room cards and trusted algorithms and submits a free job once', async () => {
  await setup()
  expect(screen.getByRole('searchbox')).toBeInTheDocument()
  expect(screen.queryByText('Untrusted')).not.toBeInTheDocument()
  expect(screen.getByDisplayValue('room::free')).toBeChecked()
  expect(screen.getByDisplayValue('room::paid')).not.toBeChecked()
  const button = await acceptTerms()
  const form = button.closest('form')
  fireEvent.submit(form)
  fireEvent.submit(form)
  await screen.findByText(/Your job started successfully/)
  expect(prepareNodeCompute).toHaveBeenCalledTimes(1)
  expect(prepareNodeCompute).toHaveBeenCalledWith(
    asset.id,
    algorithm.id,
    'room',
    300
  )
  expect(startNodeCompute).toHaveBeenCalledTimes(1)
  expect(startNodeCompute).toHaveBeenCalledWith(
    expect.objectContaining({ datasets: expect.any(Array) }),
    signer
  )
  expect(localStorage.getItem('cliox-op-compute:0x123')).toBe('free-job')
})

test('quotes and orders fixed-price assets before starting with the connected wallet', async () => {
  const quote = {
    plan,
    orders: [{ input: plan.datasets[0], purchase: { type: 'fixed' } }],
    charges: [
      { assetDid: asset.id, label: 'Dataset', symbol: 'credit', amount: '2' },
      { label: 'Maximum compute fee', symbol: 'credit', amount: '3' },
      { label: 'New escrow deposit', symbol: 'credit', amount: '3' }
    ]
  }
  ;(prepareNodePaidCompute as jest.Mock).mockResolvedValue(quote)
  ;(startNodePaidCompute as jest.Mock).mockResolvedValue({ jobId: 'paid-job' })
  await setup()
  fireEvent.click(screen.getByDisplayValue('room::paid'))
  await screen.findByText('You will pay')
  expect(getNodeComputeHistory).toHaveBeenCalledWith('0x456', asset.id)
  fireEvent.click(await acceptTerms())
  await screen.findByText(/Your job started successfully/)
  expect(orderNodePaidAsset).toHaveBeenCalledWith(
    quote,
    asset.id,
    walletSigner,
    expect.any(Function)
  )
  expect(prepareNodePaidCompute).toHaveBeenCalledWith(
    asset.id,
    algorithm.id,
    'room',
    300,
    walletSigner
  )
  expect(startNodePaidCompute).toHaveBeenCalledWith(
    expect.objectContaining({ orders: quote.orders }),
    walletSigner,
    expect.any(Function)
  )
  expect(localStorage.getItem('cliox-op-compute:0x456')).toBe('paid-job')
})

test('surfaces failed checks through a toast before asking for a signature', async () => {
  ;(prepareNodeCompute as jest.Mock).mockRejectedValueOnce(
    new Error('Unavailable')
  )
  await setup()
  fireEvent.click(await acceptTerms())
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Unavailable'))
  expect(startNodeCompute).not.toHaveBeenCalled()
})

test('shows the private-algorithm alert and its trusted datasets from the Node', async () => {
  ;(getOceanNodeAssets as jest.Mock).mockResolvedValue([asset])
  renderPanel(algorithm)
  expect(await screen.findByText('Dataset')).toBeInTheDocument()
  expect(
    screen.getByText(/set to private by the publisher/)
  ).toBeInTheDocument()
  expect(getNodeEnvironments).not.toHaveBeenCalled()
  expect(getOceanNodeAlgorithms).not.toHaveBeenCalled()
})

test('polls running jobs and stops after the Node reports completion', async () => {
  jest.useFakeTimers()
  try {
    ;(getNodeComputeHistory as jest.Mock)
      .mockResolvedValueOnce([{ status: 1 }])
      .mockResolvedValue([{ status: 70 }])
    await setup()
    expect(getNodeComputeHistory).toHaveBeenCalledTimes(1)
    await act(async () => {
      jest.advanceTimersByTime(5000)
    })
    expect(getNodeComputeHistory).toHaveBeenCalledTimes(2)
    await act(async () => {
      jest.advanceTimersByTime(10000)
    })
    expect(getNodeComputeHistory).toHaveBeenCalledTimes(2)
  } finally {
    jest.useRealTimers()
  }
})

test('uses the selected algorithm from a searchable allow-all dataset', async () => {
  renderPanel({
    ...asset,
    services: [
      {
        ...asset.services[0],
        compute: {
          ...asset.services[0].compute,
          publisherTrustedAlgorithms: [
            { did: '*', filesChecksum: '*', containerSectionChecksum: '*' }
          ]
        }
      }
    ]
  })
  expect(await screen.findByText('Untrusted')).toBeInTheDocument()
  expect(
    screen.getByText('Select an algorithm to calculate the Compute Job price')
  ).toBeInTheDocument()
  fireEvent.change(screen.getByRole('searchbox'), {
    target: { value: 'untrust' }
  })
  expect(screen.queryByText('Classifier')).not.toBeInTheDocument()
  fireEvent.click(screen.getByDisplayValue('untrusted'))
  await waitFor(() =>
    expect(screen.getByDisplayValue('untrusted')).toBeChecked()
  )
  fireEvent.click(await acceptTerms())
  await screen.findByText(/Your job started successfully/)
  expect(prepareNodeCompute).toHaveBeenCalledWith(
    asset.id,
    'untrusted',
    'room',
    300
  )
})

test('retries a failed preview before enabling a paid checkout', async () => {
  ;(prepareNodePaidCompute as jest.Mock)
    .mockRejectedValueOnce(new Error('Temporary quote error'))
    .mockResolvedValue({
      orders: [],
      charges: [{ label: 'Maximum compute fee', amount: '1', symbol: 'credit' }]
    })
  renderPanel({
    ...asset,
    stats: { ...asset.stats, price: { ...asset.stats.price, value: 1 } }
  })
  const retry = await screen.findByRole('button', { name: 'Retry' })
  expect(screen.getByDisplayValue('room::paid')).toBeChecked()
  for (const box of screen.getAllByRole('checkbox')) fireEvent.click(box)
  await waitFor(() => expect(retry).toBeEnabled())
  fireEvent.click(retry)
  expect(await screen.findByText('You will pay')).toBeInTheDocument()
  expect(startNodePaidCompute).not.toHaveBeenCalled()
})
