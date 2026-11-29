import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Signer } from 'ethers'
import NodeCompute from '.'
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

jest.mock('wagmi', () => ({ useNetwork: () => ({ chain: { id: 11155420 } }) }))
jest.mock('@utils/nodeCompute', () => ({
  ...jest.requireActual('@utils/nodeCompute'),
  getNodeEnvironments: jest.fn(),
  prepareNodeCompute: jest.fn(),
  startNodeCompute: jest.fn()
}))
jest.mock('@utils/nodePaidCompute', () => ({
  orderNodePaidAsset: jest.fn(),
  prepareNodePaidCompute: jest.fn(),
  startNodePaidCompute: jest.fn()
}))
const asset = {
  id: `did:op:${'b'.repeat(64)}`,
  metadata: { type: 'algorithm' }
} as AssetExtended
const dataset = `did:op:${'a'.repeat(64)}`
beforeEach(() => {
  jest.clearAllMocks()
  localStorage.clear()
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

async function setup() {
  render(
    <NodeCompute
      asset={asset}
      signer={{} as Signer}
      accountId="0x123"
      walletSigner={{} as Signer}
      walletAccountId="0x456"
    />
  )
  await screen.findByRole('option', { name: /AgrospAI CPU/ })
  fireEvent.change(screen.getByLabelText('Dataset DID'), {
    target: { value: dataset }
  })
}

test('shows paid room resources and runtime instead of the free room limits', async () => {
  await setup()
  expect(screen.getByText('Allowed runtime 10–600 seconds')).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Compute type'), {
    target: { value: 'paid' }
  })
  expect(
    screen.getByRole('option', { name: 'AgrospAI CPU · Paid' })
  ).toBeInTheDocument()
  expect(
    screen.getByText('Allowed runtime 60–3600 seconds')
  ).toBeInTheDocument()
  expect(
    screen.queryByText('Allowed runtime 10–600 seconds')
  ).not.toBeInTheDocument()
  expect(screen.getByText('Requested 1 vCPU')).toBeInTheDocument()
  expect(screen.getByText('Room limit 1–2 vCPU')).toBeInTheDocument()
  expect(screen.getByText('Room limit 1–4 GiB')).toBeInTheDocument()
  expect(screen.getByText('Room limit 1–10 GiB')).toBeInTheDocument()
  expect(
    screen.getByText('GPU resources are unavailable in this room.')
  ).toBeInTheDocument()
})

test('buys only the selected asset from a reviewed quote', async () => {
  const quote = {
    orders: [
      {
        name: 'Classifier',
        input: { documentId: asset.id },
        purchase: { type: 'fixed' }
      }
    ],
    charges: [{ label: 'Classifier', amount: '2.5', symbol: 'credit' }]
  }
  ;(prepareNodePaidCompute as jest.Mock).mockResolvedValue(quote)
  ;(orderNodePaidAsset as jest.Mock).mockResolvedValue('0x1234')
  await setup()
  fireEvent.change(screen.getByLabelText('Compute type'), {
    target: { value: 'paid' }
  })
  fireEvent.click(screen.getByRole('button', { name: 'Review price' }))
  fireEvent.click(
    await screen.findByRole('button', { name: 'Buy access to Classifier' })
  )
  expect(
    await screen.findByRole('link', { name: 'View asset order transaction' })
  ).toBeInTheDocument()
  expect(orderNodePaidAsset).toHaveBeenCalledWith(
    quote,
    asset.id,
    expect.anything(),
    expect.any(Function)
  )
  expect(startNodePaidCompute).not.toHaveBeenCalled()
})

test('requires successful checks and invalidates them when inputs change', async () => {
  ;(prepareNodeCompute as jest.Mock).mockResolvedValue({ datasets: [] })
  await setup()
  const start = screen.getByRole('button', { name: 'Start free compute' })
  expect(start).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Check assets' }))
  await waitFor(() => expect(start).toBeEnabled())
  fireEvent.change(screen.getByLabelText('Maximum runtime (seconds)'), {
    target: { value: '60' }
  })
  expect(start).toBeDisabled()
  expect(startNodeCompute).not.toHaveBeenCalled()
})

test('requires the user to review both fee currencies before offering paid checkout', async () => {
  ;(prepareNodePaidCompute as jest.Mock).mockResolvedValue({
    charges: [
      { label: 'Enron classifier', amount: '2.5', symbol: 'credit' },
      { label: 'Maximum compute fee', amount: '5.0', symbol: 'devEURAU' }
    ]
  })
  await setup()
  fireEvent.change(screen.getByLabelText('Compute type'), {
    target: { value: 'paid' }
  })
  const pay = screen.getByRole('button', { name: 'Pay and start compute' })
  expect(pay).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Review price' }))
  expect(await screen.findByText(/2.5 credit/)).toBeInTheDocument()
  expect(screen.getByText(/5.0 devEURAU/)).toBeInTheDocument()
  expect(pay).toBeEnabled()
  expect(startNodePaidCompute).not.toHaveBeenCalled()
  fireEvent.change(screen.getByLabelText('Maximum runtime (seconds)'), {
    target: { value: '120' }
  })
  expect(pay).toBeDisabled()
})

test('displays index failure before requesting a wallet signature', async () => {
  ;(prepareNodeCompute as jest.Mock).mockRejectedValue(
    new Error('AgrospAI (404): DDO not found')
  )
  await setup()
  fireEvent.click(screen.getByRole('button', { name: 'Check assets' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('DDO not found')
  expect(
    screen.getByRole('button', { name: 'Start free compute' })
  ).toBeDisabled()
  expect(startNodeCompute).not.toHaveBeenCalled()
})

test('rechecks before submit and prevents duplicate jobs while running', async () => {
  ;(prepareNodeCompute as jest.Mock).mockResolvedValue({ datasets: [] })
  ;(startNodeCompute as jest.Mock).mockResolvedValue({
    jobId: 'engine-job',
    status: 1,
    statusText: 'Queued'
  })
  await setup()
  fireEvent.click(screen.getByRole('button', { name: 'Check assets' }))
  const start = screen.getByRole('button', { name: 'Start free compute' })
  await waitFor(() => expect(start).toBeEnabled())
  fireEvent.click(start)
  expect(await screen.findByText('engine-job')).toBeInTheDocument()
  expect(start).toBeDisabled()
  expect(prepareNodeCompute).toHaveBeenCalledTimes(2)
  expect(startNodeCompute).toHaveBeenCalledTimes(1)
  expect(localStorage.getItem('cliox-op-compute:0x123')).toBe('engine-job')
})
